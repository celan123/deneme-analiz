import React from 'react';

/** ARMA LİG arması: zafer podyumunda üç çocuk (public/logo.svg). */
export const Logo: React.FC<{ className?: string }> = ({
  className = 'w-10 h-10',
}) => (
  <img
    src="/logo.svg"
    alt="ARMA LİG"
    width={512}
    height={512}
    draggable={false}
    className={`shrink-0 select-none ${className}`}
  />
);
