import React from 'react';

interface ToolbarProps {
  selectedTool: string;
  onSelectTool: (tool: string) => void;
  selectedColor: string;
  onSelectColor: (color: string) => void;
  strokeWidth: number;
  onStrokeWidthChange: (width: number) => void;
  onDeleteSelected: () => void;
  hasSelection: boolean;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  selectedTool,
  onSelectTool,
  selectedColor,
  onSelectColor,
  strokeWidth,
  onStrokeWidthChange,
  onDeleteSelected,
  hasSelection
}) => {
  const tools = [
    { id: 'select', icon: '🖱️', label: 'Select' },
    { id: 'rectangle', icon: '⬜', label: 'Rectangle' },
    { id: 'circle', icon: '⭕', label: 'Circle' },
    { id: 'line', icon: '📏', label: 'Line' },
    { id: 'freehand', icon: '✏️', label: 'Freehand' },
    { id: 'text', icon: 'T', label: 'Text' }
  ];

  const colors = [
    '#000000', // Black
    '#ef4444', // Red
    '#22c55e', // Green
    '#3b82f6', // Blue
    '#eab308', // Yellow
    '#a855f7', // Purple
  ];

  return (
    <div style={styles.toolbar}>
      {/* Tools */}
      <div style={styles.toolGroup}>
        {tools.map(tool => (
          <button
            key={tool.id}
            onClick={() => onSelectTool(tool.id)}
            style={{
              ...styles.toolButton,
              backgroundColor: selectedTool === tool.id ? '#e5e7eb' : 'transparent',
              border: selectedTool === tool.id ? '2px solid #3b82f6' : '1px solid #d1d5db'
            }}
            title={tool.label}
          >
            {tool.icon}
          </button>
        ))}
      </div>

      {/* Divider */}
      <div style={styles.divider} />

      {/* Colors */}
      <div style={styles.toolGroup}>
        {colors.map(color => (
          <button
            key={color}
            onClick={() => onSelectColor(color)}
            style={{
              ...styles.colorButton,
              backgroundColor: color,
              border: selectedColor === color ? '3px solid #3b82f6' : '2px solid transparent'
            }}
            title={color}
          />
        ))}
      </div>

      {/* Divider */}
      <div style={styles.divider} />

      {/* Stroke Width */}
      <div style={styles.toolGroup}>
        <label style={styles.label}>Width:</label>
        <input
          type="range"
          min="1"
          max="20"
          value={strokeWidth}
          onChange={(e) => onStrokeWidthChange(Number(e.target.value))}
          style={styles.slider}
        />
        <span style={styles.strokeValue}>{strokeWidth}px</span>
      </div>

      {/* Divider */}
      <div style={styles.divider} />

      {/* Delete Button */}
      <div style={styles.toolGroup}>
        <button
          onClick={onDeleteSelected}
          disabled={!hasSelection}
          style={{
            ...styles.deleteButton,
            opacity: hasSelection ? 1 : 0.5,
            cursor: hasSelection ? 'pointer' : 'not-allowed'
          }}
        >
          🗑️ Delete
        </button>
      </div>
    </div>
  );
};

const styles: { [key: string]: React.CSSProperties } = {
  toolbar: {
    position: 'fixed',
    top: '20px',
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '12px 20px',
    backgroundColor: 'white',
    borderRadius: '12px',
    boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
    zIndex: 1000
  },
  toolGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px'
  },
  toolButton: {
    width: '40px',
    height: '40px',
    borderRadius: '8px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '18px',
    cursor: 'pointer',
    transition: 'all 0.2s'
  },
  colorButton: {
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    cursor: 'pointer',
    transition: 'all 0.2s'
  },
  divider: {
    width: '1px',
    height: '32px',
    backgroundColor: '#e5e7eb',
    margin: '0 4px'
  },
  label: {
    fontSize: '12px',
    color: '#6b7280',
    marginRight: '8px'
  },
  slider: {
    width: '100px',
    cursor: 'pointer'
  },
  strokeValue: {
    fontSize: '12px',
    color: '#6b7280',
    marginLeft: '8px',
    minWidth: '35px'
  },
  deleteButton: {
    padding: '8px 16px',
    borderRadius: '8px',
    border: '1px solid #ef4444',
    backgroundColor: '#fef2f2',
    color: '#dc2626',
    fontSize: '14px',
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'all 0.2s'
  }
};
