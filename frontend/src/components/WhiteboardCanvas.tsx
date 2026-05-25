import React, { useState, useRef, useEffect } from 'react';
import { WhiteboardObject } from '../types';

interface CanvasProps {
  objects: WhiteboardObject[];
  onCreateObject: (type: string, data: any) => string;
  onUpdateObject: (id: string, data: any) => void;
  onDeleteObject: (id: string) => void;
  selectedTool: string;
  selectedColor: string;
  strokeWidth: number;
}

export const WhiteboardCanvas: React.FC<CanvasProps> = ({
  objects,
  onCreateObject,
  onUpdateObject,
  onDeleteObject,
  selectedTool,
  selectedColor,
  strokeWidth
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentPoints, setCurrentPoints] = useState<{x: number; y: number}[]>([]);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [dragStart, setDragStart] = useState<{x: number; y: number} | null>(null);

  // Render all objects
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw all objects
    objects.forEach(obj => {
      if (obj.deleted) return;

      ctx.strokeStyle = obj.data.color || selectedColor;
      ctx.fillStyle = obj.data.color || selectedColor;
      ctx.lineWidth = obj.data.stroke_width || strokeWidth;

      switch (obj.type) {
        case 'rectangle':
          if (obj.data.x !== undefined && obj.data.y !== undefined && 
              obj.data.width !== undefined && obj.data.height !== undefined) {
            ctx.strokeRect(
              obj.data.x,
              obj.data.y,
              obj.data.width,
              obj.data.height
            );
          }
          break;

        case 'circle':
          if (obj.data.x !== undefined && obj.data.y !== undefined && 
              obj.data.width !== undefined && obj.data.height !== undefined) {
            const centerX = obj.data.x + obj.data.width / 2;
            const centerY = obj.data.y + obj.data.height / 2;
            const radiusX = Math.abs(obj.data.width / 2);
            const radiusY = Math.abs(obj.data.height / 2);
            
            ctx.beginPath();
            ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, 2 * Math.PI);
            ctx.stroke();
          }
          break;

        case 'line':
          if (obj.data.x !== undefined && obj.data.y !== undefined && 
              obj.data.width !== undefined && obj.data.height !== undefined) {
            ctx.beginPath();
            ctx.moveTo(obj.data.x, obj.data.y);
            ctx.lineTo(obj.data.x + obj.data.width, obj.data.y + obj.data.height);
            ctx.stroke();
          }
          break;

        case 'freehand':
          if (obj.data.points && obj.data.points.length > 1) {
            ctx.beginPath();
            ctx.moveTo(obj.data.points[0].x, obj.data.points[0].y);
            for (let i = 1; i < obj.data.points.length; i++) {
              ctx.lineTo(obj.data.points[i].x, obj.data.points[i].y);
            }
            ctx.stroke();
          }
          break;

        case 'text':
          if (obj.data.x !== undefined && obj.data.y !== undefined && obj.data.content) {
            ctx.font = `${obj.data.stroke_width || 16}px Arial`;
            ctx.fillText(obj.data.content, obj.data.x, obj.data.y);
          }
          break;
      }

      // Highlight selected object
      if (selectedObjectId === obj.id) {
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 2;
        
        if (obj.type === 'rectangle' || obj.type === 'circle') {
          ctx.strokeRect(
            (obj.data.x || 0) - 5,
            (obj.data.y || 0) - 5,
            (obj.data.width || 0) + 10,
            (obj.data.height || 0) + 10
          );
        }
      }
    });

    // Draw current drawing in progress
    if (currentPoints.length > 1 && selectedTool === 'freehand') {
      ctx.strokeStyle = selectedColor;
      ctx.lineWidth = strokeWidth;
      ctx.beginPath();
      ctx.moveTo(currentPoints[0].x, currentPoints[0].y);
      for (let i = 1; i < currentPoints.length; i++) {
        ctx.lineTo(currentPoints[i].x, currentPoints[i].y);
      }
      ctx.stroke();
    }
  }, [objects, currentPoints, selectedObjectId, selectedColor, strokeWidth]);

  // Handle mouse events
  const getMousePos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pos = getMousePos(e);

    if (selectedTool === 'select') {
      // Check if clicked on an object
      const clickedObject = objects.find(obj => {
        if (obj.deleted) return false;
        
        if (obj.type === 'rectangle' || obj.type === 'circle') {
          return (
            pos.x >= (obj.data.x || 0) &&
            pos.x <= (obj.data.x || 0) + (obj.data.width || 0) &&
            pos.y >= (obj.data.y || 0) &&
            pos.y <= (obj.data.y || 0) + (obj.data.height || 0)
          );
        }
        return false;
      });

      setSelectedObjectId(clickedObject ? clickedObject.id : null);
      setDragStart(pos);
    } else if (selectedTool === 'freehand') {
      setIsDrawing(true);
      setCurrentPoints([pos]);
    } else {
      // Start creating shape
      setIsDrawing(true);
      setCurrentPoints([pos]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pos = getMousePos(e);

    if (isDrawing) {
      if (selectedTool === 'freehand') {
        setCurrentPoints(prev => [...prev, pos]);
      } else {
        setCurrentPoints([currentPoints[0], pos]);
      }
    } else if (selectedTool === 'select' && dragStart && selectedObjectId) {
      // Drag object
      const dx = pos.x - dragStart.x;
      const dy = pos.y - dragStart.y;

      const obj = objects.find(o => o.id === selectedObjectId);
      if (obj) {
        onUpdateObject(selectedObjectId, {
          ...obj.data,
          x: (obj.data.x || 0) + dx,
          y: (obj.data.y || 0) + dy
        });
        setDragStart(pos);
      }
    }
  };

  const handleMouseUp = () => {
    if (isDrawing && currentPoints.length > 0) {
      if (selectedTool === 'freehand') {
        onCreateObject('freehand', {
          points: currentPoints,
          color: selectedColor,
          stroke_width: strokeWidth
        });
      } else if (currentPoints.length === 2) {
        const start = currentPoints[0];
        const end = currentPoints[1];
        
        let objectType = selectedTool;
        let data: any = {
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x),
          height: Math.abs(end.y - start.y),
          color: selectedColor,
          stroke_width: strokeWidth
        };

        if (objectType === 'text') {
          const text = prompt('Enter text:');
          if (text) {
            data.content = text;
          } else {
            setIsDrawing(false);
            setCurrentPoints([]);
            return;
          }
        }

        onCreateObject(objectType, data);
      }
    }

    setIsDrawing(false);
    setCurrentPoints([]);
    setDragStart(null);
  };

  return (
    <canvas
      ref={canvasRef}
      width={window.innerWidth}
      height={window.innerHeight}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      style={{
        cursor: selectedTool === 'select' ? 'default' : 'crosshair',
        display: 'block'
      }}
    />
  );
};
