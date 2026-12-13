import { code128Widths } from "@shared/code128";

/** A Code 128 barcode as SVG, always black on white. `module` is the narrowest bar width in SVG units. */
export function Barcode({ value, height = 48, module = 1.5, className }: { value: string; height?: number; module?: number; className?: string }) {
  const widths = code128Widths(value);
  const quiet = 10;
  const total = widths.reduce((s, w) => s + w, 0) + quiet * 2;
  let x = quiet;
  const bars: React.ReactNode[] = [];
  widths.forEach((w, i) => {
    if (i % 2 === 0) bars.push(<rect key={i} x={x} y={0} width={w} height={height} />);
    x += w;
  });
  return (
    <svg className={className} viewBox={`0 0 ${total} ${height}`} width={total * module} height={height} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={`Barcode ${value}`}>
      <rect x={0} y={0} width={total} height={height} fill="#fff" />
      <g fill="#000">{bars}</g>
    </svg>
  );
}
