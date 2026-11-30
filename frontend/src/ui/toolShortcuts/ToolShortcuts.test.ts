import { describe, expect, it } from 'vitest';
import { getToolShortcutHints } from './getToolShortcutHints';

describe('contextual shortcut hints', () => {
    it('changes hints with the selected tool and selection', () => {
        expect(getToolShortcutHints('pan', false, null)).toEqual([
            { key: 'M', name: 'Board Info' },
        ]);
        expect(getToolShortcutHints('stroke', false, null)).toContainEqual(
            { key: 'CTRL', name: 'Straight Line' },
        );
        expect(getToolShortcutHints('stroke', false, null)).toContainEqual(
            { key: 'ALT', name: 'Toggle continuous draw' },
        );
        expect(getToolShortcutHints('stroke', false, null)).toContainEqual(
            { key: 'SPACE', name: 'Toggle smoothing' },
        );
        expect(getToolShortcutHints('rectangle', false, null)).toContainEqual(
            { key: 'CTRL', name: 'Square' },
        );
        expect(getToolShortcutHints('triangle', false, null)).toContainEqual(
            { key: 'CTRL', name: 'Square' },
        );
        expect(getToolShortcutHints('select', true, null)).toEqual([
            { key: 'M', name: 'Board Info' },
            { key: 'CTRL', name: 'Multi-select' },
            { key: 'DEL', name: 'Delete Selection' },
        ]);
        expect(getToolShortcutHints('select', true, null, null, true)).toContainEqual(
            { key: 'ALT', name: 'Toggle continuous draw' },
        );
    });

    it('shows menu keys in place of tool keys', () => {
        expect(getToolShortcutHints('stroke', false, 'shape')).toEqual([
            { key: 'M', name: 'Board Info' },
            { key: '1–6', name: 'Choose Shape' },
        ]);
        expect(getToolShortcutHints('rectangle', false, 'drawing')).toEqual([
            { key: 'M', name: 'Board Info' },
            { key: '1–2', name: 'Choose Drawing Tool' },
        ]);
    });

    it('shows resize modifiers instead of multi-select during a resize', () => {
        expect(getToolShortcutHints('select', true, null, 'rectangle')).toEqual([
            { key: 'M', name: 'Board Info' },
            { key: 'CTRL', name: 'Square resize' },
            { key: 'DEL', name: 'Delete Selection' },
        ]);
        expect(getToolShortcutHints('select', true, null, 'circle')).toEqual([
            { key: 'M', name: 'Board Info' },
            { key: 'DEL', name: 'Delete Selection' },
        ]);
    });
});
