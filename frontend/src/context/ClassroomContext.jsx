import React, { createContext, useContext, useState, useEffect } from "react";

const ClassroomContext = createContext();

export function ClassroomProvider({ children }) {
    // classroomId, classroomName
    const [selectedClassroom, setSelectedClassroom] = useState(() => {
        const saved = localStorage.getItem("selectedClassroom");
        return saved ? JSON.parse(saved) : null;
    });

    useEffect(() => {
        if (selectedClassroom) {
            localStorage.setItem("selectedClassroom", JSON.stringify(selectedClassroom));
        } else {
            localStorage.removeItem("selectedClassroom");
        }
    }, [selectedClassroom]);

    const setClassroom = (classroom) => {
        setSelectedClassroom(classroom);
    };

    const clearClassroom = () => {
        setSelectedClassroom(null);
    };

    return (
        <ClassroomContext.Provider value={{ selectedClassroom, setClassroom, clearClassroom }}>
            {children}
        </ClassroomContext.Provider>
    );
}

export function useClassroom() {
    return useContext(ClassroomContext);
}
