import React from 'react';
import { Lesson } from '../types';

interface LeftLessonMenuProps {
  ownLessons: Lesson[];
  sharedLessons: Lesson[];
  publicLessons: Lesson[];
  activeLesson: Lesson | null;
  setActiveKey: (key: string) => void;
  user: any | null;
  isAdmin: boolean;
  onLessonSelect: (lesson: Lesson) => void;
}

export const LeftLessonMenu: React.FC<LeftLessonMenuProps> = ({
  ownLessons,
  sharedLessons,
  publicLessons,
  activeLesson,
  setActiveKey,
  user,
  isAdmin,
  onLessonSelect,
}) => {
  return null;
};