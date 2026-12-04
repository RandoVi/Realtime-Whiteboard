import type { BoardObject } from "@common/types";
import type { Editor } from "../../editor/Editor";
import type {
    PropertySection as PropertySectionType,
} from "../../objects/properties/ObjectProperty";

import { getObjectProperties } from "../../objects/getObjectProperties";
import { PropertyInput } from "./PropertyInput";
import { PropertyRow } from "./PropertyRow";

type Props = {
    title: string;
    section: PropertySectionType;
    object: BoardObject;
    editor: Editor;
};

export function PropertySection({
    title,
    section,
    object,
    editor,
}: Props) {
    const properties = getObjectProperties(object)
        .filter(property => property.section === section);
    const showTextBackground = section === "appearance" && object.type === "text";
    const borderObject = section === "appearance" && (object.type === "textbox" || object.type === "text")
        ? object : null;

    if (properties.length === 0 && !showTextBackground && !borderObject) {
        return null;
    }

    return (
        <section className="inspector-section">
            <h4>{title}</h4>

            {properties.map(property => (
                <PropertyRow
                    key={property.key}
                    label={property.label}
                >
                    <PropertyInput
                        property={property}
                        value={(object as Record<string, unknown>)[property.key] ??
                            (property.key === "fontStyle" ? "normal"
                                : property.key === "textDecoration" ? "none" : undefined)}
                        onChange={editor.bindProperty(property.key)}
                    />
                </PropertyRow>
            ))}

            {showTextBackground && (
                <div className="property-row">
                    <label>Background</label>
                    <div className="property-control text-background-control">
                        <button
                            className="property-toggle"
                            type="button"
                            aria-pressed={Boolean(object.background && object.background !== "transparent")}
                            onClick={() => editor.bindProperty("background")(
                                object.background && object.background !== "transparent" ? "transparent" : "#FFF8F1"
                            )}
                        >
                            {object.background && object.background !== "transparent" ? "On" : "Off"}
                        </button>
                        {object.background && object.background !== "transparent" && (
                            <input
                                type="color"
                                aria-label="Text background color"
                                value={/^#[0-9a-f]{6}$/i.test(object.background) ? object.background : "#FFF8F1"}
                                onChange={event => editor.bindProperty("background")(event.target.value)}
                            />
                        )}
                    </div>
                </div>
            )}

            {borderObject && (
                <>
                    <div className="property-row">
                        <label>Border</label>
                        <div className="property-control text-background-control">
                            <button
                                className="property-toggle"
                                type="button"
                                aria-label={`${borderObject.type === "textbox" ? "Textbox" : "Text object"} border`}
                                aria-pressed={Boolean(borderObject.stroke && borderObject.strokeWidth && borderObject.strokeWidth > 0)}
                                onClick={() => editor.execute({
                                    type: "updateBoardObject",
                                    boardObjectId: borderObject.id,
                                    updates: borderObject.stroke && borderObject.strokeWidth && borderObject.strokeWidth > 0
                                        ? { strokeWidth: 0 }
                                        : { stroke: borderObject.stroke || "#1E3A5F", strokeWidth: 2 },
                                })}
                            >
                                {borderObject.stroke && borderObject.strokeWidth && borderObject.strokeWidth > 0 ? "On" : "Off"}
                            </button>
                            {borderObject.stroke && borderObject.strokeWidth && borderObject.strokeWidth > 0 && (
                                <input
                                    type="color"
                                    aria-label="Border color"
                                    value={/^#[0-9a-f]{6}$/i.test(borderObject.stroke) ? borderObject.stroke : "#1E3A5F"}
                                    onChange={event => editor.bindProperty("stroke")(event.target.value)}
                                />
                            )}
                        </div>
                    </div>
                    {borderObject.stroke && borderObject.strokeWidth && borderObject.strokeWidth > 0 && (
                        <div className="property-row">
                            <label>Border width</label>
                            <div className="property-control">
                                <PropertyInput
                                    property={{ key: "strokeWidth", label: "Border width", type: "number", section: "appearance", min: 0.5, max: 50, step: 0.5 }}
                                    value={borderObject.strokeWidth}
                                    onChange={value => {
                                        const width = Number(value);
                                        if (Number.isFinite(width) && width >= 0.5 && width <= 50) {
                                            editor.bindProperty("strokeWidth")(width);
                                        }
                                    }}
                                />
                            </div>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
