export type TextStyleRun = {
    start: number;
    end: number;
    fill?: string;
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    fontStyle?: "normal" | "italic";
    textDecoration?: "none" | "underline";
};

export type CanvasText = {
    id: string;
    type: "text";

    x: number;
    y: number;

    width: number;
    height: number;
    rotation: number;

    text: string;

    fontSize: number;
    fontFamily: string;
    fontWeight: number;
    fontStyle?: "normal" | "italic";
    textDecoration?: "none" | "underline";
    textAlign?: "left" | "center";
    runs?: TextStyleRun[];
    background?: string;
    stroke?: string;
    strokeWidth?: number;

    fill: string;
}
