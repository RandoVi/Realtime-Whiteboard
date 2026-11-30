import type { Tool } from '../../types/Tool';
import type { BoardObject } from '@common/types';
import { getToolShortcutHints, type OpenToolMenu } from './getToolShortcutHints';
import styles from './ToolShortcuts.module.css';

type ToolShortcutsProps = {
    editor: {
        undo: () => void;
        redo: () => void;
        canUndo: () => boolean;
        canRedo: () => boolean;
    };
    tool: Tool;
    hasSelection: boolean;
    openMenu: OpenToolMenu;
    resizeObjectType: BoardObject['type'] | null;
    selectedStroke?: boolean;
};

export function ToolShortcuts({ editor, tool, hasSelection, openMenu, resizeObjectType, selectedStroke }: ToolShortcutsProps) {
    const hints = getToolShortcutHints(tool, hasSelection, openMenu, resizeObjectType, selectedStroke);

    return (
        <div className={styles.toolShortcuts}>
            <div className={styles.historyButtons}>
                <button
                    type="button"
                    aria-label="Undo"
                    data-tooltip="Undo"
                    className={styles.historyButton}
                    onClick={() => editor.undo()}
                    disabled={!editor.canUndo()}
                >
                    ↶
                </button>

                <button
                    type="button"
                    aria-label="Redo"
                    data-tooltip="Redo"
                    className={styles.historyButton}
                    onClick={() => editor.redo()}
                    disabled={!editor.canRedo()}
                >
                    ↷
                </button>
            </div>

            {hints.map(({ key, name }) => (
                <div className={styles.toolShortcut} key={`${key}-${name}`}>
                    <div className={styles.toolShortcutKey}>{key}</div>
                    <div className={styles.toolShortcutName}>{name}</div>
                </div>
            ))}
        </div>
    );
}
