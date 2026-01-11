import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useClassroom } from "../context/ClassroomContext";

function ClassroomSelectionPage({ onLogout }) {
    const [classrooms, setClassrooms] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // New classroom form state
    const [newClassName, setNewClassName] = useState("");
    const [creating, setCreating] = useState(false);

    const navigate = useNavigate();
    const { setClassroom } = useClassroom();

    useEffect(() => {
        fetchClassrooms();
    }, []);

    const fetchClassrooms = async () => {
        try {
            setLoading(true);
            const res = await api.getClassrooms();
            setClassrooms(res.data);
        } catch (err) {
            console.error(err);
            setError("Failed to load classrooms");
        } finally {
            setLoading(false);
        }
    };

    const handleSelectClassroom = (cls) => {
        setClassroom(cls);
        navigate("/dashboard");
    };

    const handleCreateClassroom = async (e) => {
        e.preventDefault();
        if (!newClassName.trim()) return;

        try {
            setCreating(true);
            const res = await api.createClassroom({ name: newClassName });
            // success
            setClassrooms([res.data, ...classrooms]);
            setNewClassName("");
            // optionally auto-select
            // handleSelectClassroom(res.data);
        } catch (err) {
            console.error(err);
            alert(err.response?.data?.error || "Failed to create classroom");
        } finally {
            setCreating(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50">
                <p className="text-gray-500">Loading classrooms...</p>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col items-center py-12 px-4 sm:px-6 lg:px-8">
            <div className="max-w-md w-full space-y-8">
                <div>
                    <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900">
                        Select a Classroom
                    </h2>
                    <p className="mt-2 text-center text-sm text-gray-600">
                        Choose a classroom to manage or create a new one.
                    </p>
                </div>

                {error && (
                    <div className="bg-red-50 text-red-700 p-3 rounded text-sm text-center">
                        {error}
                    </div>
                )}

                <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10">
                    <form onSubmit={handleCreateClassroom} className="mb-8">
                        <label
                            htmlFor="new-class"
                            className="block text-sm font-medium text-gray-700 mb-1"
                        >
                            Create New Classroom
                        </label>
                        <div className="flex gap-2">
                            <input
                                id="new-class"
                                type="text"
                                required
                                className="appearance-none block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                placeholder="e.g. Year 10 Math"
                                value={newClassName}
                                onChange={(e) => setNewClassName(e.target.value)}
                            />
                            <button
                                type="submit"
                                disabled={creating}
                                className="inline-flex justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                            >
                                {creating ? "..." : "Add"}
                            </button>
                        </div>
                    </form>

                    <div className="space-y-3">
                        {classrooms.length === 0 ? (
                            <p className="text-center text-gray-500 italic">
                                No classrooms found. Create one above!
                            </p>
                        ) : (
                            classrooms.map((cls) => (
                                <button
                                    key={cls._id}
                                    onClick={() => handleSelectClassroom(cls)}
                                    className="w-full flex justify-between items-center p-4 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors text-left"
                                >
                                    <span className="font-medium text-indigo-600 truncate">
                                        {cls.name}
                                    </span>
                                    <span className="text-xs text-gray-400">
                                        Created {new Date(cls.createdAt).toLocaleDateString()}
                                    </span>
                                </button>
                            ))
                        )}
                    </div>

                    <div className="mt-6 border-t pt-4">
                        <button
                            onClick={onLogout}
                            className="w-full text-center text-sm text-gray-500 hover:text-gray-700 underline"
                        >
                            Logout
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default ClassroomSelectionPage;
