import type { Tool } from '../../types/Tool';
import type { BoardObject } from '@common/types';

export type OpenToolMenu = 'drawing' | 'shape' | null;

type KeyHint = {
    key: string;
    name: string;
};

export function getToolShortcutHints(
    tool: Tool,
    hasSelection: boolean,
    openMenu: OpenToolMenu,
    resizeObjectType: BoardObject['type'] | null = null,
    selectedStroke = false,
): KeyHint[] {
    const hints: KeyHint[] = [{ key: 'M', name: 'Board Info' }];

    if (resizeObjectType) {
        if (resizeObjectType !== 'circle') {
            hints.push({ key: 'CTRL', name: 'Square resize' });
        }

        if (hasSelection) {
            hints.push({ key: 'DEL', name: 'Delete Selection' });
        }

        return hints;
    }

    if (openMenu === 'shape') {
        return [...hints, { key: '1–6', name: 'Choose Shape' }];
    }

    if (openMenu === 'drawing') {
        return [...hints, { key: '1–2', name: 'Choose Drawing Tool' }];
    }

    if (tool === 'select') {
        hints.push({ key: 'CTRL', name: 'Multi-select' });
    } else if (tool === 'stroke') {
        hints.push({ key: 'CTRL', name: 'Straight Line' });
    } else if (
        tool === 'rectangle' || tool === 'triangle' || tool === 'arrow' ||
        tool === 'text' || tool === 'textbox'
    ) {
        hints.push({ key: 'CTRL', name: 'Square' });
    }

    if (tool === 'stroke' || (tool === 'select' && selectedStroke)) {
        hints.push({ key: 'ALT', name: 'Toggle continuous draw' });
        hints.push({ key: 'SPACE', name: 'Toggle smoothing' });
    }

    if (hasSelection) {
        hints.push({ key: 'DEL', name: 'Delete Selection' });
    }

    return hints;
}
