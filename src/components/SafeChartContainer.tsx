import React, { useLayoutEffect, useRef, useState } from "react";
import { ResponsiveContainer } from "recharts";

interface SafeChartContainerProps {
  children: React.ReactElement;
  className?: string;
  minHeight?: number;
}

export default function SafeChartContainer({
  children,
  className = "",
  minHeight = 160
}: SafeChartContainerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      if (nextW > 0 && nextH > 0) {
        setSize((prev) => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
      }
    };

    measure();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => {
        measure();
      });
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return (
    <div
      ref={containerRef}
      className={`w-full min-w-0 ${className}`}
      style={{ minHeight }}
    >
      {size.width > 0 && size.height > 0 ? (
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          minHeight={0}
          initialDimension={size}
        >
          {children}
        </ResponsiveContainer>
      ) : null}
    </div>
  );
}
