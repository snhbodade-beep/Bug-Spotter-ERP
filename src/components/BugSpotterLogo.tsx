import React from "react";

interface BugSpotterLogoProps {
  className?: string;
  size?: number;
}

export default function BugSpotterLogo({ className = "", size = 34 }: BugSpotterLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bugSpotterStroke" x1="6" y1="6" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="55%" stopColor="#22D3EE" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
        <radialGradient id="bugSpotterGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="21" r="16" fill="url(#bugSpotterGlow)" />
      {/* Antennae */}
      <path
        d="M15.5 11.5L12.5 7.5M24.5 11.5L27.5 7.5"
        stroke="url(#bugSpotterStroke)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Upper & Mid & Lower Legs */}
      <path
        d="M11 17L6.5 15M29 17L33.5 15M10 22.5H5.5M30 22.5H34.5M11.5 28L7.5 31.5M28.5 28L32.5 31.5"
        stroke="url(#bugSpotterStroke)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Head */}
      <path
        d="M15 14.5C15 11.8 17.2 10 20 10C22.8 10 25 11.8 25 14.5"
        stroke="url(#bugSpotterStroke)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Body Shell */}
      <rect
        x="11.5"
        y="14.5"
        width="17"
        height="18"
        rx="8.5"
        fill="rgba(7, 18, 31, 0.7)"
        stroke="url(#bugSpotterStroke)"
        strokeWidth="2"
      />
      {/* Center seam & spots */}
      <path
        d="M20 15V32.5"
        stroke="url(#bugSpotterStroke)"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="15.8" cy="20.5" r="1.4" fill="#67E8F9" />
      <circle cx="24.2" cy="20.5" r="1.4" fill="#67E8F9" />
      <circle cx="16.2" cy="26.2" r="1.2" fill="#22D3EE" />
      <circle cx="23.8" cy="26.2" r="1.2" fill="#22D3EE" />
    </svg>
  );
}
