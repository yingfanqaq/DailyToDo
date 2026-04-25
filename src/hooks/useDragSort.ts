import {type MouseEvent as ReactMouseEvent, useCallback, useEffect, useRef, useState} from 'react';

import {api} from '../api';
import type {ListLayoutConfig} from '../types';

export type SortScope = 'habit'|'task'|'reward';

/**
 * A hook that encapsulates drag-to-reorder logic for entity lists.
 * Returns the sort mouse-down handler, drop indicator state, and
 * a way to plug the current layout in/out.
 */
export function useDragSort(
    layoutConfig: ListLayoutConfig, onLayoutChange: (next: ListLayoutConfig) => void,
    onError: (msg: string) => void) {
    const pointerSortStateRef   = useRef<{
        scope: SortScope; sourceId: string; active: boolean; targetId: string | null;
        position: 'before' | 'after';
      }|null>(null);
    const pointerSortCleanupRef = useRef<(() => void)|null>(null);

    const [dropIndicator, setDropIndicator] =
        useState<{scope: SortScope; id: string; position: 'before' | 'after';}|null>(null);

    // Clean up on unmount
    useEffect(() => {
        return () => {
            pointerSortCleanupRef.current?.();
            pointerSortCleanupRef.current = null;
            document.body.classList.remove('sorting-active');
        };
    }, []);

    const handleSortMouseDown =
        useCallback((event: ReactMouseEvent<HTMLLIElement>, scope: SortScope, id: string) => {
            const handle = (event.target as HTMLElement).closest('.drag-handle');
            if (!handle) return;
            event.preventDefault();

            pointerSortCleanupRef.current?.();

            const state: NonNullable<typeof pointerSortStateRef.current> =
                {scope, sourceId: id, active: false, targetId: null, position: 'after'};
            pointerSortStateRef.current = state;

            const startX    = event.clientX;
            const startY    = event.clientY;
            const THRESHOLD = 4;

            const onMove = (moveEvent: PointerEvent) => {
                if (!state.active) {
                    const dx = moveEvent.clientX - startX;
                    const dy = moveEvent.clientY - startY;
                    if (Math.abs(dx) + Math.abs(dy) < THRESHOLD) return;
                    state.active = true;
                    document.body.classList.add('sorting-active');
                }

                const el = document.elementsFromPoint(moveEvent.clientX, moveEvent.clientY)
                               .find(
                                   (node) => node instanceof HTMLElement &&
                                       node.dataset.sortScope === scope && node.dataset.sortId &&
                                       node.dataset.sortId !== state.sourceId) as HTMLElement |
                    undefined;

                if (!el?.dataset.sortId) {
                    if (state.targetId) {
                        state.targetId = null;
                        setDropIndicator(null);
                    }
                    return;
                }

                const rect                  = el.getBoundingClientRect();
                const half                  = rect.top + rect.height / 2;
                const pos: 'before'|'after' = moveEvent.clientY < half ? 'before' : 'after';

                if (state.targetId !== el.dataset.sortId || state.position !== pos) {
                    state.targetId = el.dataset.sortId;
                    state.position = pos;
                    setDropIndicator({scope, id: el.dataset.sortId, position: pos});
                }
            };

            const commitReorder = async () => {
                if (!state.active || !state.targetId || state.targetId === state.sourceId) return;

                const orderKey = scope === 'habit' ? 'habitOrder' :
                    scope === 'task'               ? 'taskOrder' :
                                                     'rewardOrder';

                const order   = [...layoutConfig[orderKey]];
                const fromIdx = order.indexOf(state.sourceId);
                if (fromIdx >= 0) order.splice(fromIdx, 1);
                let toIdx = order.indexOf(state.targetId);
                if (toIdx < 0) toIdx = order.length;
                if (state.position === 'after') toIdx += 1;
                order.splice(toIdx, 0, state.sourceId);

                const nextLayout: ListLayoutConfig = {...layoutConfig, [orderKey]: order};
                onLayoutChange(nextLayout);

                try {
                    await api.saveListLayoutConfig(nextLayout);
                } catch (err) {
                    onError(err instanceof Error ? err.message : String(err));
                }
            };

            const onUp = () => {
                pointerSortCleanupRef.current?.();
            };

            const cleanup = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                document.body.classList.remove('sorting-active');
                setDropIndicator(null);
                void commitReorder();
                pointerSortStateRef.current   = null;
                pointerSortCleanupRef.current = null;
            };

            pointerSortCleanupRef.current = cleanup;

            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
        }, [layoutConfig, onLayoutChange, onError]);

    return {dropIndicator, handleSortMouseDown};
}
