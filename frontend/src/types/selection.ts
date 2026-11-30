export const HANDLE_SIZE = 8
export const SELECTION_BOX_LINE_WIDTH = 2

export type ResizeHandle =
    | 'nw'
    | 'ne'
    | 'sw'
    | 'se'
    | 'n'
    | 's'
    | "w"
    | "e";

export const CORNER_RESIZE_HANDLES: ResizeHandle[] = ['nw', 'ne', 'sw', 'se'];
export const BOX_RESIZE_HANDLES: ResizeHandle[] = [
    'nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e',
];
