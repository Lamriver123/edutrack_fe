"use client";

import { Sparkles } from "lucide-react";
import {
  useEffect,
  useRef,
  type PointerEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { fabPosition } from "./ai-schedule-chat-position";
import styles from "./ai-schedule-chat.module.css";

export function AiScheduleChatButton({ onClick }: { onClick: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dragStart = useRef({ x: 0, y: 0 });
  const startTranslate = useRef({ x: 0, y: 0 });
  const isDragging = useRef(false);
  const hasDragged = useRef(false);

  useEffect(() => {
    if (buttonRef.current) {
      buttonRef.current.style.transform = `translate(${fabPosition.x}px, ${fabPosition.y}px)`;
    }
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    isDragging.current = true;
    hasDragged.current = false;
    dragStart.current = { x: e.clientX, y: e.clientY };
    startTranslate.current = { ...fabPosition };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!isDragging.current || !buttonRef.current) return;

    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;

    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      hasDragged.current = true;
    }

    if (hasDragged.current) {
      e.preventDefault();
      let newX = startTranslate.current.x + dx;
      let newY = startTranslate.current.y + dy;

      const minX = -window.innerWidth + 90;
      const maxX = 0;
      const minY = -window.innerHeight + 90;
      const maxY = 0;

      newX = Math.max(minX, Math.min(newX, maxX));
      newY = Math.max(minY, Math.min(newY, maxY));

      Object.assign(fabPosition, { x: newX, y: newY });

      buttonRef.current.style.transition = "none";
      buttonRef.current.style.transform = `translate(${fabPosition.x}px, ${fabPosition.y}px)`;
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    isDragging.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
    if (buttonRef.current) {
      buttonRef.current.style.transition =
        "all 0.25s cubic-bezier(0.16, 1, 0.3, 1)";
    }
  };

  const handleClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (hasDragged.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onClick();
  };

  return (
    <button
      aria-label="Mở trợ lý AI"
      className={styles.fab}
      onClick={handleClick}
      onPointerCancel={handlePointerUp}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      ref={buttonRef}
      type="button"
    >
      <Sparkles size={24} />
    </button>
  );
}
