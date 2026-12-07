import React from 'react';
import { metniBicimle } from '../utils/metniBicimle';

interface FormattedQuestionTextProps {
  text: string;
  className?: string;
}

export const FormattedQuestionText: React.FC<FormattedQuestionTextProps> = ({
  text,
  className = '',
}) => {
  return (
    <div className={`whitespace-pre-line ${className}`}>
      {metniBicimle(text, 't', 'font-extrabold text-slate-950')}
    </div>
  );
};
