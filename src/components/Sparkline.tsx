import { useEffect, useRef } from 'react';
import { drawSparkline } from '../lib/renderers';

interface SparklineProps {
  id: string;
  data: number[];
  max: number;
  className?: string;
}

export function Sparkline({ id, data, max, className }: SparklineProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current) drawSparkline(canvasRef.current, data, max);
  }, [data, max]);

  return <canvas ref={canvasRef} id={id} className={className} />;
}
