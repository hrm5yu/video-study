import { bodyPixels, pixelColors, pixelHeight, pixelShadow, pixelWidth, shadowPixels } from './iconPixels';

const path = (cells: {x: number; y: number}[]) => cells.map(({x, y}) => `M${x} ${y}h1v1h-1z`).join('');

export function BrandIcon() {
  return <svg className="brand-icon" viewBox={`0 0 ${pixelWidth} ${pixelHeight}`} shapeRendering="crispEdges" aria-hidden="true">
    <path d={path(shadowPixels)} fill={pixelShadow}/>
    {Object.values(pixelColors).map(color => <path key={color} d={path(bodyPixels.filter(pixel => pixel.color === color))} fill={color}/>)}
  </svg>;
}
