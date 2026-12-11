'use client';

import { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { useIsDark } from '@/hooks/use-is-dark';
import { SimulationHourData, Junction, Pipe, Sink } from '@/types/simulation';
import { Building, BuildingType } from '@/types/building';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import { getBuildingTypeColor } from '@/lib/building-colors';

type ComponentType = 'junction' | 'pipe' | 'sink';
type ComponentUnion = Junction | Pipe | Sink;

type ResolvedPipe = {
  pipe: Pipe;
  from: Junction;
  to: Junction;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

type ResolvedSink = {
  sink: Sink;
  x: number;
  y: number;
  size: number;
  baseX: number;
  baseY: number;
  building: Building | null;
};

interface Simulation2DViewProps {
  data: SimulationHourData | null;
  /** Shown instead of the network while there is no data. */
  emptyMessage?: string;
  buildings: Building[];
  onComponentClick: (component: ComponentUnion | null, type: ComponentType | null) => void;
  selectedComponent?: ComponentUnion | null;
  selectedComponentType?: ComponentType | null;
}

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

/** The zoom at which the whole network fits the canvas, clear of the floating controls. */
function fitScale(canvas: HTMLCanvasElement, bounds: Bounds): number {
  const padding = 100;
  // a network on a single line has no extent in one direction
  const boundsWidth = Math.max(bounds.maxX - bounds.minX, 1);
  const boundsHeight = Math.max(bounds.maxY - bounds.minY, 1);
  const scaleX = (canvas.width - 2 * padding) / boundsWidth;
  const scaleY = (canvas.height - 2 * padding) / boundsHeight;
  return Math.max(0.05, Math.min(10, Math.min(scaleX, scaleY) * 0.9));
}

export const Simulation2DView = ({ 
  data, 
  emptyMessage = 'No simulation data to display',
  buildings,
  onComponentClick,
  selectedComponent,
  selectedComponentType
}: Simulation2DViewProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [isInitialized, setIsInitialized] = useState(false);

  // Store clickable arrows for navigation
  const navigationArrows = useRef<Array<{
    x: number;
    y: number;
    targetId: string;
    targetType: ComponentType;
  }>>([]);

  // Theme-aware styles
  const isDark = useIsDark();
  const glassyBg = isDark ? 'bg-black/20' : 'bg-white/90';
  const glassyBorder = isDark ? 'border-white/10' : 'border-gray-200';
  const textPrimary = isDark ? 'text-white' : 'text-gray-900';
  const hoverBg = isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100';

  const elementCounts = useMemo(() => ({
    junctions: data?.junctions.length ?? 0,
    pipes: data?.pipes.length ?? 0,
    sinks: data?.sinks.length ?? 0,
  }), [data]);

  const junctionById = useMemo(() => {
    if (!data) return new Map<string, Junction>();
    const map = new Map<string, Junction>();
    for (const j of data.junctions) map.set(j.id, j);
    return map;
  }, [data]);

  const buildingById = useMemo(() => {
    const map = new Map<number, Building>();
    for (const b of buildings) map.set(b.id, b);
    return map;
  }, [buildings]);

  const resolvedPipes: ResolvedPipe[] = useMemo(() => {
    if (!data) return [];
    const res: ResolvedPipe[] = [];
    for (const p of data.pipes) {
      const from = junctionById.get(p.from_junction);
      const to = junctionById.get(p.to_junction);
      if (!from || !to) continue;
      const [x1, y1] = from.coordinates;
      const [x2, y2] = to.coordinates;
      const minX = Math.min(x1, x2);
      const minY = Math.min(y1, y2);
      const maxX = Math.max(x1, x2);
      const maxY = Math.max(y1, y2);
      res.push({ pipe: p, from, to, x1, y1, x2, y2, minX, minY, maxX, maxY });
    }
    return res;
  }, [data, junctionById]);

  const resolvedSinks: ResolvedSink[] = useMemo(() => {
    if (!data || data.junctions.length === 0 || data.sinks.length === 0) return [];
    
    const res: ResolvedSink[] = [];
    
    // Count sinks per junction for positioning
    const sinksByJunction = new Map<string, Sink[]>();
    for (const sink of data.sinks) {
      const junctionId = sink.junction_id || '';
      if (!sinksByJunction.has(junctionId)) {
        sinksByJunction.set(junctionId, []);
      }
      sinksByJunction.get(junctionId)!.push(sink);
    }
    
    for (const sink of data.sinks) {
      // Find the junction this sink is connected to
      let nearestJunction = sink.junction_id ? junctionById.get(sink.junction_id) : null;
      
      // Fallback to first junction if not found
      if (!nearestJunction) {
        nearestJunction = data.junctions[0];
      }
      
      if (!nearestJunction?.coordinates) continue;
      
      const [baseX, baseY] = nearestJunction.coordinates;
      
      // Get building if available
      const building: Building | null = sink.building_id ? (buildingById.get(sink.building_id) || null) : null;
      
      let x: number, y: number;
      
      if (building && building.center) {
        // If sink has a building, position sink at building center
        x = building.center[0];
        y = building.center[1];
      } else {
        // Otherwise position around junction (for sinks without buildings)
        const junctionId = sink.junction_id || '';
        const sinksAtJunction = sinksByJunction.get(junctionId) || [];
        const indexAtJunction = sinksAtJunction.indexOf(sink);
        
        const angle = (indexAtJunction * 60) * (Math.PI / 180);
        const distance = 25;
        x = baseX + Math.cos(angle) * distance;
        y = baseY + Math.sin(angle) * distance;
      }
      
      // Safe consumption ratio calculation
      const consumptionRatio = (sink.max_hourly_consumption && sink.max_hourly_consumption > 0)
        ? Math.min(sink.hourly_flow / sink.max_hourly_consumption, 1)
        : 0.5; // Default to medium size if no consumption data
      
      const baseSize = 5; // Smaller sink sizes
      const maxSize = 10;
      const size = baseSize + (maxSize - baseSize) * consumptionRatio;
      
      res.push({ sink, x, y, size, baseX, baseY, building });
    }
    
    return res;
  }, [data, junctionById, buildingById]);

  const pipeDiameterRange = useMemo(() => {
    if (!data || data.pipes.length === 0) {
      return { min: 0, max: 0 };
    }

    const diameters = data.pipes
      .map((pipe) => pipe.diameter_mm)
      .filter((diameter): diameter is number => typeof diameter === 'number' && diameter > 0);

    if (diameters.length === 0) {
      return { min: 0, max: 0 };
    }

    return {
      min: Math.min(...diameters),
      max: Math.max(...diameters),
    };
  }, [data]);

  const getPipeLineWidth = useCallback((pipe: Pipe) => {
    const defaultWidth = 3;
    const minWidth = 2;
    const maxWidth = 8;

    const diameter = pipe.diameter_mm;
    if (!diameter || diameter <= 0) {
      return defaultWidth;
    }

    if (pipeDiameterRange.max <= pipeDiameterRange.min) {
      return 5;
    }

    const normalized = (diameter - pipeDiameterRange.min) / (pipeDiameterRange.max - pipeDiameterRange.min);
    return minWidth + normalized * (maxWidth - minWidth);
  }, [pipeDiameterRange]);

  // Calculate bounds of all components for proper centering
  const getBounds = useCallback(() => {
    if (!data || data.junctions.length === 0) return null;
    
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    
    data.junctions.forEach(junction => {
      const [x, y] = junction.coordinates;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    });
    
    return { minX, minY, maxX, maxY };
  }, [data]);

  // Helper function to get building color based on type
  const getBuildingColor = useCallback((type: BuildingType) => {
    return getBuildingTypeColor(type, isDark);
  }, [isDark]);

  const getBuildingStrokeColor = useCallback(() => {
    return isDark ? '#D1D5DB' : '#455A64';
  }, [isDark]);

  // Helper function to draw a small arrow pointing in a direction
  const drawArrow = useCallback((
    ctx: CanvasRenderingContext2D, 
    fromX: number, 
    fromY: number, 
    toX: number, 
    toY: number, 
    targetId: string,
    targetType: ComponentType,
    arrowDistance: number = 15
  ) => {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    if (distance === 0) return;
    
    // Normalize direction
    const dirX = dx / distance;
    const dirY = dy / distance;
    
    // Arrow position (a bit away from the center)
    const arrowX = fromX + dirX * arrowDistance;
    const arrowY = fromY + dirY * arrowDistance;
    
    // Store arrow for click detection
    navigationArrows.current.push({
      x: arrowX,
      y: arrowY,
      targetId,
      targetType
    });
    
    // Arrow head size
    const headLength = 6;
    const headWidth = 4;
    
    // Calculate arrow head points
    const angle = Math.atan2(dy, dx);
    const perpAngle = angle + Math.PI / 2;
    
    ctx.save();
    ctx.fillStyle = '#ffeb3b'; // Uniform yellow color
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    
    // Draw arrow triangle
    ctx.beginPath();
    ctx.moveTo(arrowX + Math.cos(angle) * headLength, arrowY + Math.sin(angle) * headLength);
    ctx.lineTo(arrowX + Math.cos(perpAngle) * headWidth, arrowY + Math.sin(perpAngle) * headWidth);
    ctx.lineTo(arrowX - Math.cos(perpAngle) * headWidth, arrowY - Math.sin(perpAngle) * headWidth);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    
    ctx.restore();
  }, []);

  const drawBuilding = useCallback((ctx: CanvasRenderingContext2D, building: Building) => {
    // Draw building outline using corners
    if (building.corners && building.corners.length >= 4) {
      ctx.beginPath();
      
      for (let i = 0; i < building.corners.length; i++) {
        const [x, y] = building.corners[i];
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.closePath();
      
      // Fill with building type color (semi-transparent)
      const color = getBuildingColor(building.building_type);
      ctx.fillStyle = color + '60'; // Add 38% transparency (60 in hex)
      ctx.fill();
      
      // Stroke the outline
      ctx.strokeStyle = getBuildingStrokeColor();
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }, [getBuildingColor, getBuildingStrokeColor]);

  const drawJunction = useCallback((ctx: CanvasRenderingContext2D, junction: Junction, shouldDrawLabels: boolean) => {
    const [x, y] = junction.coordinates;
    const radius = junction.is_source ? 7.5 : 3.5;
    
    // Check if this junction is selected
    const isSelected = selectedComponentType === 'junction' && selectedComponent?.id === junction.id;
    
    // Green color for junctions (later we'll add yellow/red based on load)
    let color = '#22c55e'; // Green
    
    if (junction.anomaly > 0) {
      color = '#ef4444'; // Red for anomaly
    } else if (junction.is_source) {
      color = '#00e5ff'; // Distinct cyan for external grids
    }

    // Dedicated source ring highlight (always visible)
    if (junction.is_source) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 3.5, 0, 2 * Math.PI);
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y, radius + 6, 0, 2 * Math.PI);
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Highlight selected junction with bright outline
    if (isSelected) {
      // Outer glow
      ctx.beginPath();
      ctx.arc(x, y, radius + 2, 0, 2 * Math.PI);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.stroke();
      
      // Inner bright border
      ctx.beginPath();
      ctx.arc(x, y, radius + 2, 0, 2 * Math.PI);
      ctx.strokeStyle = '#ffeb3b';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Simple circle
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    
    // Stroke for better visibility
    if (!isSelected) {
      ctx.strokeStyle = isDark ? '#ffffff40' : '#00000040';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Draw navigation arrows for selected junction
    if (isSelected && data) {
      // Draw arrows to connected pipes
      const connectedPipes = data.pipes.filter(
        p => p.from_junction === junction.id || p.to_junction === junction.id
      );
      
      connectedPipes.forEach(pipe => {
        const otherJunctionId = pipe.from_junction === junction.id ? pipe.to_junction : pipe.from_junction;
        const otherJunction = data.junctions.find(j => j.id === otherJunctionId);
        if (otherJunction) {
          const [otherX, otherY] = otherJunction.coordinates;
          drawArrow(ctx, x, y, otherX, otherY, pipe.id, 'pipe', 8);
        }
      });
      
      // Draw arrows to connected sinks
      const connectedSinks = data.sinks.filter(s => s.junction_id === junction.id);
      connectedSinks.forEach(sink => {
        const resolvedSink = resolvedSinks.find(rs => rs.sink.id === sink.id);
        if (resolvedSink) {
          drawArrow(ctx, x, y, resolvedSink.x, resolvedSink.y, sink.id, 'sink', 8);
        }
      });
    }

    // Source indicator
    if (shouldDrawLabels && junction.is_source) {
      ctx.fillStyle = '#00131a';
      ctx.font = `bold ${Math.max(radius, 8)}px Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('S', x, y);
    }

    if (shouldDrawLabels && junction.anomaly > 0) {
      ctx.save();
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 12px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', x, y - 14);
      ctx.restore();
    }
  }, [data, drawArrow, isDark, resolvedSinks, selectedComponent?.id, selectedComponentType]);

  const drawPipe = useCallback((ctx: CanvasRenderingContext2D, pipe: Pipe, from: Junction, to: Junction, shouldDrawLabels: boolean) => {
    const [x1, y1] = from.coordinates;
    const [x2, y2] = to.coordinates;
    const lineWidth = getPipeLineWidth(pipe);

    // Check if this pipe is selected
    const isSelected = selectedComponentType === 'pipe' && selectedComponent?.id === pipe.id;

    // Green color for pipes (later we'll add yellow/red based on load)
    let color = '#22c55e'; // Green
    
    if (pipe.anomaly > 0) {
      color = '#ef4444'; // Red for anomaly
    }

    // Highlight selected pipe with bright outline
    if (isSelected) {
      // Outer black border
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = lineWidth + 3;
      ctx.lineCap = 'round';
      ctx.stroke();
      
      // Inner bright border
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = '#ffeb3b';
      ctx.lineWidth = lineWidth + 1.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Draw navigation arrows for selected pipe
    if (isSelected) {
      // Calculate pipe center
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      
      // Draw arrows to both junctions
      drawArrow(ctx, midX, midY, x1, y1, pipe.from_junction, 'junction');
      drawArrow(ctx, midX, midY, x2, y2, pipe.to_junction, 'junction');
    }

    // Anomaly indicator
    if (shouldDrawLabels && pipe.anomaly > 0) {
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      
      ctx.save();
      ctx.fillStyle = '#fbbf24';
      ctx.font = '12px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', midX, midY - 15);
      ctx.restore();
    }
  }, [drawArrow, getPipeLineWidth, selectedComponent?.id, selectedComponentType]);

  const drawSink = useCallback((ctx: CanvasRenderingContext2D, rs: ResolvedSink, shouldDrawLabels: boolean) => {
    const { x, y, size, sink, baseX, baseY, building } = rs;

    // Check if this sink is selected
    const isSelected = selectedComponentType === 'sink' && selectedComponent?.id === sink.id;

    // Circle for sink center
    let color = '#a78bfa'; // Purple
    
    if (sink.anomaly > 0) {
      color = '#ef4444'; // Red for anomaly
    }

    // Highlight selected sink with bright outline
    if (isSelected) {
      // Outer black border
      ctx.beginPath();
      ctx.arc(x, y, size * 0.5 + 2, 0, 2 * Math.PI);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.stroke();
      
      // Inner bright border
      ctx.beginPath();
      ctx.arc(x, y, size * 0.5 + 2, 0, 2 * Math.PI);
      ctx.strokeStyle = '#ffeb3b';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(x, y, size * 0.5, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();

    if (shouldDrawLabels && sink.anomaly > 0) {
      ctx.save();
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 12px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', x, y - (size * 0.5 + 8));
      ctx.restore();
    }
    
    // Draw navigation arrow for selected sink
    if (isSelected && sink.junction_id && data) {
      const junction = data.junctions.find(j => j.id === sink.junction_id);
      if (junction) {
        const [jx, jy] = junction.coordinates;
        drawArrow(ctx, x, y, jx, jy, sink.junction_id, 'junction');
      }
    }
    
    // Connection line to junction (only if sink is not at junction position)
    if (shouldDrawLabels && building && Math.abs(x - baseX) + Math.abs(y - baseY) > 1) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(baseX, baseY);
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.3)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [data, drawArrow, selectedComponent?.id, selectedComponentType]);

  const drawVisualization = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear navigation arrows from previous frame
    navigationArrows.current = [];

    // Clear canvas with theme-aware background
    ctx.fillStyle = isDark ? '#0a0a0a' : '#f8fafc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Add subtle grid pattern (skip when zoomed far out for perf)
    if (scale > 0.4) {
      const drawGrid = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
        const gridSize = 50;
        ctx.strokeStyle = isDark ? '#1a1a1a' : '#e2e8f0';
        ctx.lineWidth = 0.5;
        
        for (let x = 0; x <= width; x += gridSize) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
          ctx.stroke();
        }
        
        for (let y = 0; y <= height; y += gridSize) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }
      };
      drawGrid(ctx, canvas.width, canvas.height);
    }

    // Set up coordinate system
    ctx.save();
    ctx.translate(offset.x + canvas.width / 2, offset.y + canvas.height / 2);
    ctx.scale(scale, scale);

    // Get bounds and center the view
    const bounds = getBounds();
    if (bounds) {
      const centerX = -(bounds.minX + bounds.maxX) / 2;
      const centerY = -(bounds.minY + bounds.maxY) / 2;
      ctx.translate(centerX, centerY);
    }

    // Compute LOD toggles
    const heavyCount = elementCounts.junctions + elementCounts.pipes + elementCounts.sinks;
    const shouldDrawLabels = scale > 0.9 && heavyCount < 10000;

    // Compute viewport in world coords for culling
    const toWorld = (sx: number, sy: number) => {
      let wx = sx - canvas.width / 2 - offset.x;
      let wy = sy - canvas.height / 2 - offset.y;
      wx = wx / scale;
      wy = wy / scale;
      if (bounds) {
        const cx = -(bounds.minX + bounds.maxX) / 2;
        const cy = -(bounds.minY + bounds.maxY) / 2;
        wx = wx - cx;
        wy = wy - cy;
      }
      return { x: wx, y: wy };
    };
    const v0 = toWorld(0, 0);
    const v1 = toWorld(canvas.width, canvas.height);
    const viewMinX = Math.min(v0.x, v1.x) - 20;
    const viewMinY = Math.min(v0.y, v1.y) - 20;
    const viewMaxX = Math.max(v0.x, v1.x) + 20;
    const viewMaxY = Math.max(v0.y, v1.y) + 20;

    // Draw pipes first (behind everything), cull by viewport
    for (const rp of resolvedPipes) {
      if (
        rp.maxX < viewMinX || rp.minX > viewMaxX ||
        rp.maxY < viewMinY || rp.minY > viewMaxY
      ) continue;
      drawPipe(ctx, rp.pipe, rp.from, rp.to, shouldDrawLabels);
    }

    // Draw buildings (for sinks with building_id)
    for (const rs of resolvedSinks) {
      if (rs.building && rs.building.corners && rs.building.corners.length >= 4) {
        drawBuilding(ctx, rs.building);
      }
    }

    // Create a set of building junction coordinates to skip
    const buildingJunctionCoords = new Set<string>();
    for (const rs of resolvedSinks) {
      if (rs.building && rs.building.center) {
        // Use string key for Set lookup
        buildingJunctionCoords.add(`${rs.building.center[0]},${rs.building.center[1]}`);
      }
    }

    // Draw junctions (skip building junctions)
    for (const junction of data.junctions) {
      const [jx, jy] = junction.coordinates;
      if (jx < viewMinX || jx > viewMaxX || jy < viewMinY || jy > viewMaxY) continue;
      
      // Skip if this is a building junction
      const coordKey = `${jx},${jy}`;
      if (buildingJunctionCoords.has(coordKey)) continue;
      
      drawJunction(ctx, junction, shouldDrawLabels);
    }

    // Draw sinks positioned near junctions
    for (const rs of resolvedSinks) {
      if (rs.x < viewMinX || rs.x > viewMaxX || rs.y < viewMinY || rs.y > viewMaxY) continue;
      drawSink(ctx, rs, shouldDrawLabels);
    }

    ctx.restore();

    // Start with the whole network in view
    if (!isInitialized && bounds) {
      setScale(fitScale(canvas, bounds));
      setOffset({ x: 0, y: 0 });
      setIsInitialized(true);
    }
  }, [data, scale, offset, getBounds, isInitialized, elementCounts, resolvedPipes, resolvedSinks, isDark, drawBuilding, drawJunction, drawPipe, drawSink]);


  const getComponentAtPosition = (x: number, y: number): {
    component: ComponentUnion;
    type: ComponentType;
  } | null => {
    if (!data) return null;

    // Transform screen coordinates to world coordinates
    const canvas = canvasRef.current;
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    
    // Reverse the transformations applied in drawVisualization
    // 1. Convert to canvas coordinates
    let canvasX = x - rect.left;
    let canvasY = y - rect.top;
    
    // 2. Reverse the translation to center (offset + canvas center)
    canvasX = canvasX - offset.x - canvas.width / 2;
    canvasY = canvasY - offset.y - canvas.height / 2;
    
    // 3. Reverse the scale
    canvasX = canvasX / scale;
    canvasY = canvasY / scale;
    
    // 4. Reverse the bounds centering
    const bounds = getBounds();
    if (bounds) {
      const centerX = -(bounds.minX + bounds.maxX) / 2;
      const centerY = -(bounds.minY + bounds.maxY) / 2;
      canvasX = canvasX - centerX;
      canvasY = canvasY - centerY;
    }

    // Create a set of building junction coordinates to skip (same as in drawing)
    const buildingJunctionCoords = new Set<string>();
    for (const rs of resolvedSinks) {
      if (rs.building && rs.building.center) {
        buildingJunctionCoords.add(`${rs.building.center[0]},${rs.building.center[1]}`);
      }
    }

    // Check junctions first (simple circles now, but skip building junctions)
    for (const junction of data.junctions) {
      const [jx, jy] = junction.coordinates;
      
      // Skip if this is a building junction
      const coordKey = `${jx},${jy}`;
      if (buildingJunctionCoords.has(coordKey)) continue;
      
      const radius = junction.is_source ? 5 : 3.5; // Match drawing function
      const distance = Math.sqrt((canvasX - jx) ** 2 + (canvasY - jy) ** 2);
      
      if (distance <= radius * 2) { // 2x multiplier for easier clicking
        return { component: junction, type: 'junction' };
      }
    }

    // Check pipes (simple lines now)
    for (const rp of resolvedPipes) {
      // Quick bbox reject
      if (
        canvasX < rp.minX - 8 || canvasX > rp.maxX + 8 ||
        canvasY < rp.minY - 8 || canvasY > rp.maxY + 8
      ) continue;
      const x1 = rp.x1, y1 = rp.y1, x2 = rp.x2, y2 = rp.y2;
      const A = canvasX - x1;
      const B = canvasY - y1;
      const C = x2 - x1;
      const D = y2 - y1;
      const dot = A * C + B * D;
      const lenSq = C * C + D * D;
      if (lenSq > 0) {
        const param = dot / lenSq;
        if (param >= 0 && param <= 1) {
          const xx = x1 + param * C;
          const yy = y1 + param * D;
          const distance = Math.sqrt((canvasX - xx) ** 2 + (canvasY - yy) ** 2);
          const hitRadius = Math.max(6, getPipeLineWidth(rp.pipe) + 3);
          if (distance <= hitRadius) {
            return { component: rp.pipe, type: 'pipe' };
          }
        }
      }
    }

    // Check sinks (simple circles now, with larger hit area)
    for (const rs of resolvedSinks) {
      const distance_to_sink = Math.sqrt((canvasX - rs.x) ** 2 + (canvasY - rs.y) ** 2);
      const hitRadius = rs.size * 2; // 2x multiplier for easier clicking (matching junctions)
      if (distance_to_sink <= hitRadius) {
        return { component: rs.sink, type: 'sink' };
      }
    }

    return null;
  };

  // Event handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    // First check if clicked on a navigation arrow
    const canvas = canvasRef.current;
    if (canvas && data) {
      const rect = canvas.getBoundingClientRect();
      
      // Convert to canvas coordinates
      let canvasX = e.clientX - rect.left;
      let canvasY = e.clientY - rect.top;
      
      // Reverse the transformations
      canvasX = canvasX - offset.x - canvas.width / 2;
      canvasY = canvasY - offset.y - canvas.height / 2;
      canvasX = canvasX / scale;
      canvasY = canvasY / scale;
      
      const bounds = getBounds();
      if (bounds) {
        const centerX = -(bounds.minX + bounds.maxX) / 2;
        const centerY = -(bounds.minY + bounds.maxY) / 2;
        canvasX = canvasX - centerX;
        canvasY = canvasY - centerY;
      }
      
      // Check if clicked on an arrow (within 8px radius)
      for (const arrow of navigationArrows.current) {
        const distance = Math.sqrt((canvasX - arrow.x) ** 2 + (canvasY - arrow.y) ** 2);
        if (distance <= 8) {
          // Find and select the target component
          let targetComponent: ComponentUnion | undefined;
          
          if (arrow.targetType === 'junction') {
            targetComponent = data.junctions.find(j => j.id === arrow.targetId);
          } else if (arrow.targetType === 'pipe') {
            targetComponent = data.pipes.find(p => p.id === arrow.targetId);
          } else if (arrow.targetType === 'sink') {
            targetComponent = data.sinks.find(s => s.id === arrow.targetId);
          }
          
          if (targetComponent) {
            onComponentClick(targetComponent, arrow.targetType);
            return; // Don't proceed with normal click handling
          }
        }
      }
    }
    
    // Normal component click handling
    const component = getComponentAtPosition(e.clientX, e.clientY);
    
    if (component) {
      onComponentClick(component.component, component.type);
    } else {
      // Deselect if clicking on empty space
      onComponentClick(null, null);
      setIsDragging(true);
      setDragStart({ x: e.clientX - offset.x, y: e.clientY - offset.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      setOffset({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y,
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas || !data) return;

    const rect = canvas.getBoundingClientRect();
    
    // Smooth zoom factor (trackpad-friendly)
    const zoomIntensity = 0.002;
    const targetScale = scale * Math.exp(-e.deltaY * zoomIntensity);
    const newScale = Math.max(0.05, Math.min(10, targetScale));

    if (newScale === scale) return;

    const bounds = getBounds();
    const centerX = bounds ? -(bounds.minX + bounds.maxX) / 2 : 0;
    const centerY = bounds ? -(bounds.minY + bounds.maxY) / 2 : 0;
    const canvasCenterX = canvas.width / 2;
    const canvasCenterY = canvas.height / 2;

    let targetScreenX: number;
    let targetScreenY: number;

    // If something is selected, zoom towards canvas center
    // Otherwise, zoom towards mouse cursor (old behavior)
    if (selectedComponent && selectedComponentType) {
      // Zoom towards canvas center
      targetScreenX = canvasCenterX;
      targetScreenY = canvasCenterY;
    } else {
      // No selection, zoom towards mouse cursor (original behavior)
      targetScreenX = e.clientX - rect.left;
      targetScreenY = e.clientY - rect.top;
    }

    // Current world coords under target screen position
    const targetWorldX = (targetScreenX - offset.x - canvasCenterX) / scale - centerX;
    const targetWorldY = (targetScreenY - offset.y - canvasCenterY) / scale - centerY;

    // Solve for new offset to keep target world point at target screen position
    const newOffsetX = targetScreenX - canvasCenterX - newScale * (targetWorldX + centerX);
    const newOffsetY = targetScreenY - canvasCenterY - newScale * (targetWorldY + centerY);

    setScale(newScale);
    setOffset({ x: newOffsetX, y: newOffsetY });
  };

  const zoomIn = () => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const nextScale = Math.min(10, scale * 1.15);
    if (nextScale === scale) return;
    
    const bounds = getBounds();
    const centerX = bounds ? -(bounds.minX + bounds.maxX) / 2 : 0;
    const centerY = bounds ? -(bounds.minY + bounds.maxY) / 2 : 0;
    const canvasCenterX = canvas.width / 2;
    const canvasCenterY = canvas.height / 2;
    
    // Always zoom towards canvas center for button clicks
    const worldX = (canvasCenterX - offset.x - canvasCenterX) / scale - centerX;
    const worldY = (canvasCenterY - offset.y - canvasCenterY) / scale - centerY;
    
    const newOffsetX = canvasCenterX - canvasCenterX - nextScale * (worldX + centerX);
    const newOffsetY = canvasCenterY - canvasCenterY - nextScale * (worldY + centerY);
    setScale(nextScale);
    setOffset({ x: newOffsetX, y: newOffsetY });
  };

  const zoomOut = () => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const nextScale = Math.max(0.05, scale / 1.15);
    if (nextScale === scale) return;
    
    const bounds = getBounds();
    const centerX = bounds ? -(bounds.minX + bounds.maxX) / 2 : 0;
    const centerY = bounds ? -(bounds.minY + bounds.maxY) / 2 : 0;
    const canvasCenterX = canvas.width / 2;
    const canvasCenterY = canvas.height / 2;
    
    // Always zoom towards canvas center for button clicks
    const worldX = (canvasCenterX - offset.x - canvasCenterX) / scale - centerX;
    const worldY = (canvasCenterY - offset.y - canvasCenterY) / scale - centerY;
    
    const newOffsetX = canvasCenterX - canvasCenterX - nextScale * (worldX + centerX);
    const newOffsetY = canvasCenterY - canvasCenterY - nextScale * (worldY + centerY);
    setScale(nextScale);
    setOffset({ x: newOffsetX, y: newOffsetY });
  };

  const fitToView = () => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;

    const bounds = getBounds();
    if (!bounds) return;

    setScale(fitScale(canvas, bounds));
    setOffset({ x: 0, y: 0 });
  };

  // Update canvas size
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
      drawVisualization();
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    return () => window.removeEventListener('resize', resizeCanvas);
  }, [drawVisualization]);

  // Reset initialization only when junction count changes significantly (new city loaded)
  // Don't reset when just time changes
  const prevJunctionCountRef = useRef<number>(0);
  useEffect(() => {
    const currentCount = data?.junctions.length ?? 0;
    const prevCount = prevJunctionCountRef.current;
    
    // If junction count changed by more than 10%, it's a new city
    if (prevCount > 0 && currentCount > 0) {
      const percentChange = Math.abs(currentCount - prevCount) / prevCount;
      if (percentChange > 0.1) {
        setIsInitialized(false);
      }
    } else if (prevCount === 0 && currentCount > 0) {
      // First data load
      setIsInitialized(false);
    }
    
    prevJunctionCountRef.current = currentCount;
  }, [data?.junctions.length]);

  // Redraw when data, view, or theme changes
  useEffect(() => {
    drawVisualization();
  }, [drawVisualization, isDark]);

  // Center selected component in the visible area (accounting for drawer)
  useEffect(() => {
    if (!selectedComponent || !selectedComponentType || !data) return;
    
    const canvas = canvasRef.current;
    if (!canvas) return;

    let componentX: number | undefined;
    let componentY: number | undefined;

    // Get coordinates based on component type
    if (selectedComponentType === 'junction') {
      const junction = selectedComponent as Junction;
      [componentX, componentY] = junction.coordinates;
    } else if (selectedComponentType === 'pipe') {
      const pipe = selectedComponent as Pipe;
      const fromJunction = junctionById.get(pipe.from_junction);
      const toJunction = junctionById.get(pipe.to_junction);
      if (fromJunction && toJunction) {
        // Center of the pipe
        componentX = (fromJunction.coordinates[0] + toJunction.coordinates[0]) / 2;
        componentY = (fromJunction.coordinates[1] + toJunction.coordinates[1]) / 2;
      }
    } else if (selectedComponentType === 'sink') {
      const sink = selectedComponent as Sink;
      // Find the resolved sink to get its position
      const resolvedSink = resolvedSinks.find(rs => rs.sink.id === sink.id);
      if (resolvedSink) {
        componentX = resolvedSink.x;
        componentY = resolvedSink.y;
      }
    }

    if (componentX === undefined || componentY === undefined) return;

    const bounds = getBounds();
    if (!bounds) return;

    const centerX = -(bounds.minX + bounds.maxX) / 2;
    const centerY = -(bounds.minY + bounds.maxY) / 2;

    // Calculate new offset to position component at canvas center
    // The transform is: ctx.translate(offset.x + canvas.width/2, offset.y + canvas.height/2)
    // So to center a world point (componentX, componentY), we need:
    // offset = -(componentX + centerX) * scale
    const newOffsetX = -(componentX + centerX) * scale;
    const newOffsetY = -(componentY + centerY) * scale;

    setOffset({ x: newOffsetX, y: newOffsetY });
  }, [selectedComponent, selectedComponentType, data, scale, junctionById, resolvedSinks, getBounds]);

  if (!data) {
    return (
      <div className={`h-full w-full ${isDark ? 'bg-gradient-to-br from-slate-900 to-black' : 'bg-gradient-to-br from-gray-100 to-gray-200'} flex items-center justify-center`}>
        <p className={`${isDark ? 'text-slate-400' : 'text-gray-600'} text-lg`}>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className={`h-full w-full relative ${isDark ? 'bg-gradient-to-br from-slate-900 to-black' : 'bg-gradient-to-br from-gray-100 to-gray-200'}`}>
      <div ref={containerRef} className="absolute inset-0">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 cursor-crosshair"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onWheel={handleWheel}
        />
        
        {/* Zoom Controls - Top Right */}
        <div className="absolute top-4 right-4 flex gap-2">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={zoomIn} 
            className={`${glassyBg} backdrop-blur-md ${glassyBorder} ${textPrimary} ${hoverBg}`}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={zoomOut} 
            className={`${glassyBg} backdrop-blur-md ${glassyBorder} ${textPrimary} ${hoverBg}`}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={fitToView} 
            className={`${glassyBg} backdrop-blur-md ${glassyBorder} ${textPrimary} ${hoverBg}`}
          >
            <Maximize2 className="h-4 w-4" />
          </Button>
        </div>

        {/* Zoom Level Indicator */}
        <div className="absolute top-16 right-4">
          <Badge className={`${glassyBg} backdrop-blur-md ${glassyBorder} ${textPrimary}`}>
            Zoom: {Math.round(scale * 100)}%
          </Badge>
        </div>
      </div>
    </div>
  );
};
