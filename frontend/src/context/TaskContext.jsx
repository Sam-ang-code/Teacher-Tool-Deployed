import React, { createContext, useContext, useState, useCallback, useRef } from "react";

const TaskContext = createContext(null);

/**
 * Task shape:
 * {
 *   id: string,
 *   type: string,           // e.g. "pdf-import", "batch-mark", "batch-grade"
 *   title: string,          // e.g. "Importing 2025 HSC Maths"
 *   status: "running" | "success" | "error",
 *   message: string,        // current status text
 *   result: any,            // data on completion (e.g. created assessment)
 *   error: string | null,
 *   createdAt: number,
 *   completedAt: number | null,
 *   seen: boolean,          // has user seen this completed task?
 *   meta: object,           // extra data (assessmentId, etc.)
 * }
 */

let _taskIdCounter = 0;
function makeTaskId() {
    return `task-${++_taskIdCounter}-${Date.now().toString(36)}`;
}

export function TaskProvider({ children }) {
    const [tasks, setTasks] = useState([]);
    const tasksRef = useRef(tasks);
    tasksRef.current = tasks;

    const addTask = useCallback(({ type, title, message = "Starting...", meta = {} }) => {
        const id = makeTaskId();
        const task = {
            id,
            type,
            title,
            status: "running",
            message,
            result: null,
            error: null,
            createdAt: Date.now(),
            completedAt: null,
            seen: false,
            meta,
        };
        setTasks((prev) => [task, ...prev]);
        return id;
    }, []);

    const updateTask = useCallback((id, patch) => {
        setTasks((prev) =>
            prev.map((t) => (t.id === id ? { ...t, ...patch } : t))
        );
    }, []);

    const completeTask = useCallback((id, { result = null, message = "Done" } = {}) => {
        setTasks((prev) =>
            prev.map((t) =>
                t.id === id
                    ? { ...t, status: "success", message, result, completedAt: Date.now() }
                    : t
            )
        );
    }, []);

    const failTask = useCallback((id, { error = "Failed", message = "An error occurred" } = {}) => {
        setTasks((prev) =>
            prev.map((t) =>
                t.id === id
                    ? { ...t, status: "error", message, error, completedAt: Date.now() }
                    : t
            )
        );
    }, []);

    const dismissTask = useCallback((id) => {
        setTasks((prev) => prev.filter((t) => t.id !== id));
    }, []);

    const markAllSeen = useCallback(() => {
        setTasks((prev) => prev.map((t) => ({ ...t, seen: true })));
    }, []);

    const clearCompleted = useCallback(() => {
        setTasks((prev) => prev.filter((t) => t.status === "running"));
    }, []);

    // Check if a task of a given type is currently running
    const isRunning = useCallback(
        (type) => tasksRef.current.some((t) => t.type === type && t.status === "running"),
        []
    );

    // Get running task of a specific type
    const getRunningTask = useCallback(
        (type) => tasksRef.current.find((t) => t.type === type && t.status === "running") || null,
        []
    );

    const value = {
        tasks,
        addTask,
        updateTask,
        completeTask,
        failTask,
        dismissTask,
        markAllSeen,
        clearCompleted,
        isRunning,
        getRunningTask,
    };

    return <TaskContext.Provider value={value}>{children}</TaskContext.Provider>;
}

export function useTask() {
    const ctx = useContext(TaskContext);
    if (!ctx) throw new Error("useTask must be used within <TaskProvider>");
    return ctx;
}

export default TaskContext;
