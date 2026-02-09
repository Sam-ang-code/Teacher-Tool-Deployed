// backend/routes/analytics.js
import express from "express";
import Submission from "../models/Submission.js";
import Student from "../models/Student.js";
import Assessment from "../models/Assessment.js";
import { requireAuth } from "./middleware.js";

const router = express.Router();
router.use(requireAuth);

/**
 * GET /analytics/dashboard
 * Returns aggregated analytics for the dashboard
 * Query params: classroomId (optional), termId (optional)
 */
router.get("/dashboard", async (req, res) => {
    try {
        const { classroomId, termId } = req.query;
        const teacherId = req.teacherId;

        // Build query filter
        const studentFilter = { teacherId };
        if (classroomId) studentFilter.classroomId = classroomId;

        // Get all students in scope
        const students = await Student.find(studentFilter).lean();
        const studentIds = students.map((s) => s._id);

        // Build submission filter - filter by termId if provided
        const submissionFilter = {
            teacherId,
            student: { $in: studentIds },
        };

        // If termId specified, filter submissions by assessments in that term
        let assessmentIdsInTerm = null;
        if (termId) {
            const termAssessments = await Assessment.find({ teacherId, termId }).select("_id").lean();
            assessmentIdsInTerm = termAssessments.map((a) => a._id);
            submissionFilter.assessment = { $in: assessmentIdsInTerm };
        }

        // Get all submissions for these students
        const submissions = await Submission.find(submissionFilter)
            .populate("student", "name studentId")
            .populate("assessment", "title questions")
            .lean();

        // Get assessments count
        const assessmentFilter = { teacherId };
        if (classroomId) assessmentFilter.classroomId = classroomId;
        if (termId) assessmentFilter.termId = termId;
        const assessmentsCount = await Assessment.countDocuments(assessmentFilter);

        // Calculate student performance (average percentage per student)
        const studentScoreMap = {};
        for (const sub of submissions) {
            const sid = sub.student?._id?.toString();
            if (!sid) continue;

            if (!studentScoreMap[sid]) {
                studentScoreMap[sid] = {
                    studentId: sid,
                    name: sub.student?.name || "Unknown",
                    scores: [],
                };
            }
            studentScoreMap[sid].scores.push(sub.percentage || 0);
        }

        const studentScores = Object.values(studentScoreMap).map((s) => ({
            studentId: s.studentId,
            name: s.name,
            avgPercentage:
                s.scores.length > 0
                    ? Math.round(s.scores.reduce((a, b) => a + b, 0) / s.scores.length)
                    : 0,
            submissionCount: s.scores.length,
        }));

        // Sort by average percentage descending
        studentScores.sort((a, b) => b.avgPercentage - a.avgPercentage);

        // Calculate question-level stats GROUPED BY ASSESSMENT
        const assessmentStats = {};
        for (const sub of submissions) {
            const assessmentId = sub.assessment?._id?.toString();
            if (!assessmentId) continue;

            if (!assessmentStats[assessmentId]) {
                assessmentStats[assessmentId] = {
                    assessmentId,
                    title: sub.assessment?.title || "Unknown Assessment",
                    submissions: 0,
                    totalPercentage: 0,
                    questions: {},
                };
            }

            assessmentStats[assessmentId].submissions++;
            assessmentStats[assessmentId].totalPercentage += sub.percentage || 0;

            // Track per-question stats within this assessment
            for (const ans of sub.answers || []) {
                const qKey = `q${ans.questionIndex}`;
                const prompt = ans.prompt || `Question ${ans.questionIndex + 1}`;
                const max = ans.maxPoints || 1;
                const awarded =
                    typeof ans.teacherAwardedPoints === "number"
                        ? ans.teacherAwardedPoints
                        : ans.awardedPoints || 0;
                const successRate = max > 0 ? awarded / max : 0;

                if (!assessmentStats[assessmentId].questions[qKey]) {
                    assessmentStats[assessmentId].questions[qKey] = {
                        questionIndex: ans.questionIndex,
                        prompt: prompt.slice(0, 100),
                        maxPoints: max,
                        attempts: 0,
                        totalSuccessRate: 0,
                    };
                }
                assessmentStats[assessmentId].questions[qKey].attempts++;
                assessmentStats[assessmentId].questions[qKey].totalSuccessRate += successRate;
            }
        }

        // Build assessment breakdown with nested questions
        const assessmentBreakdown = Object.values(assessmentStats).map((a) => {
            const avgPercentage =
                a.submissions > 0
                    ? Math.round(a.totalPercentage / a.submissions)
                    : 0;

            // Calculate per-question averages and sort by success rate (hardest first)
            const questions = Object.values(a.questions)
                .map((q) => ({
                    ...q,
                    avgSuccessRate:
                        q.attempts > 0
                            ? Math.round((q.totalSuccessRate / q.attempts) * 100)
                            : 0,
                }))
                .sort((x, y) => x.avgSuccessRate - y.avgSuccessRate);

            return {
                assessmentId: a.assessmentId,
                title: a.title,
                submissions: a.submissions,
                avgPercentage,
                questions,
            };
        }).sort((a, b) => a.avgPercentage - b.avgPercentage); // Hardest assessments first

        // Overall stats
        const totalSubmissions = submissions.length;
        const overallAvg =
            submissions.length > 0
                ? Math.round(
                    submissions.reduce((a, s) => a + (s.percentage || 0), 0) /
                    submissions.length
                )
                : 0;

        res.json({
            studentScores: studentScores.slice(0, 20), // Top 20 students
            assessmentBreakdown: assessmentBreakdown.slice(0, 10), // Top 10 assessments
            stats: {
                totalStudents: students.length,
                totalSubmissions,
                totalAssessments: assessmentsCount,
                overallAverage: overallAvg,
            },
        });
    } catch (err) {
        console.error("Analytics error:", err);
        res.status(500).json({ error: "Failed to fetch analytics" });
    }
});

export default router;
