import React, { useState, useEffect } from "react";

interface JavaConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (config: { javaPath: string; ramMB: number; jvmArgs: string }) => void;
  initialRamMB?: number;
}

export default function JavaConfigModal({ isOpen, onClose, onApply, initialRamMB = 4096 }: JavaConfigModalProps) {
  const [javaPath, setJavaPath] = useState("/usr/lib/jvm/java-21-temurin/bin/java");
  const [ramMB, setRamMB] = useState(initialRamMB);
  const [jvmArgs, setJvmArgs] = useState("-XX:+UseG1GC -XX:+ParallelRefProcEnabled");

  useEffect(() => {
    if (isOpen) {
      setRamMB(initialRamMB);
    }
  }, [isOpen, initialRamMB]);

  if (!isOpen) return null;

  function handleApply() {
    onApply({ javaPath, ramMB, jvmArgs });
    onClose();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="java-config-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Java Configuration</h3>
            <p className="modal-subtitle">Detected: Java 21.0.3 (Temurin)</p>
          </div>
          <button className="close-btn" onClick={onClose}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <line x1={18} y1={6} x2={6} y2={18} />
              <line x1={6} y1={6} x2={18} y2={18} />
            </svg>
          </button>
        </div>

        <div className="modal-content">
          <div className="form-group">
            <label>Java Path</label>
            <input
              type="text"
              value={javaPath}
              onChange={(e) => setJavaPath(e.target.value)}
              className="input-field"
            />
          </div>

          <div className="form-group">
            <label>RAM Allocation: {ramMB} MB</label>
            <input
              type="range"
              min="1024"
              max="16384"
              step="512"
              value={ramMB}
              onChange={(e) => setRamMB(Number(e.target.value))}
              className="slider"
            />
          </div>

          <div className="form-group">
            <label>JVM Arguments</label>
            <input
              type="text"
              value={jvmArgs}
              onChange={(e) => setJvmArgs(e.target.value)}
              className="input-field"
            />
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleApply}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
