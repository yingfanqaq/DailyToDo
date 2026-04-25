import {useCallback, useEffect, useRef, useState} from 'react';

/** Shared hook for lightbox state (zoom, pan, drag). */
export function useLightbox() {
    const [imageSrc, setImageSrc] = useState<string|null>(null);
    const [zoom, setZoom]         = useState(1);
    const [pan, setPan]           = useState({x: 0, y: 0});
    const dragRef =
        useRef<{dragging: boolean; startX: number; startY: number; panX: number; panY: number;}>(
            {dragging: false, startX: 0, startY: 0, panX: 0, panY: 0});

    const close = useCallback(() => {
        setImageSrc(null);
        setZoom(1);
        setPan({x: 0, y: 0});
    }, []);

    const open = useCallback((src: string) => {
        setImageSrc(src);
        setZoom(1);
        setPan({x: 0, y: 0});
    }, []);

    // Close on Escape key
    useEffect(() => {
        if (!imageSrc) return;
        const onKey = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'Escape') close();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [imageSrc, close]);

    const onWheel = useCallback((e: React.WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setZoom((prev) => {
            const delta = e.deltaY > 0 ? -0.15 : 0.15;
            return Math.max(0.2, Math.min(10, prev + delta));
        });
    }, []);

    const onMouseDown = useCallback((e: React.MouseEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        dragRef.current =
            {dragging: true, startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y};
    }, [pan]);

    const onMouseMove = useCallback((e: React.MouseEvent) => {
        const d = dragRef.current;
        if (!d.dragging) return;
        setPan({x: d.panX + (e.clientX - d.startX), y: d.panY + (e.clientY - d.startY)});
    }, []);

    const onMouseUp = useCallback(() => {
        dragRef.current.dragging = false;
    }, []);

    return {
        imageSrc,
        zoom,
        pan,
        open,
        close,
        setZoom,
        onWheel,
        onMouseDown,
        onMouseMove,
        onMouseUp,
        onMouseLeave: onMouseUp
    };
}
