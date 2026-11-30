import { useState } from "react";
import type { ObjectProperty } from "../../objects/properties/ObjectProperty";

type Props = {
    property: ObjectProperty;
    value: unknown;
    onChange: (value: unknown) => void;
};

export function PropertyInput({
    property,
    value,
    onChange,
}: Props) {
    const disabled = property.editable === false;

    switch (property.type) {

        case "boolean":
            return (
                <button
                    className="property-toggle"
                    type="button"
                    aria-pressed={value === true}
                    disabled={disabled}
                    aria-label={`${property.label}: ${value === true ? "on" : "off"}`}
                    onClick={() => onChange(value !== true)}
                >
                    {value === true ? "On" : "Off"}
                </button>
            );

        case "number":
            return (
                <NumberPropertyInput
                    property={property}
                    value={value}
                    onChange={onChange}
                    disabled={disabled}
                />
            );

        case "color":
            return (
                <input
                    className="property-input property-color-input"
                    type="color"
                    value={String(value)}
                    disabled={disabled}
                    onChange={event =>
                        onChange(event.target.value)
                    }
                />
            );

        case "text":
            return (
                <input
                    className="property-input"
                    type="text"
                    value={String(value)}
                    disabled={disabled}
                    onChange={event =>
                        onChange(event.target.value)
                    }
                />
            );

        case "select":
            return (
                <select
                    className="property-input"
                    value={String(value)}
                    disabled={disabled}
                    style={{
                        fontFamily:
                            property.key === "fontFamily"
                                ? String(value)
                                : undefined,

                        fontWeight:
                            property.key === "fontWeight"
                                ? Number(value)
                                : undefined,
                    }}
                    onChange={event => {

                        const selectedOption =
                            property.options.find(
                                option =>
                                    String(option.value) ===
                                    event.target.value
                            );

                        if (!selectedOption) {
                            return;
                        }

                        onChange(selectedOption.value);
                    }}
                >
                    {property.options.map(option => (
                        <option
                            key={String(option.value)}
                            value={String(option.value)}
                            style={{
                                fontFamily:
                                    property.key === "fontFamily"
                                        ? String(option.value)
                                        : undefined,

                                fontWeight:
                                    property.key === "fontWeight"
                                        ? Number(option.value)
                                        : undefined,
                            }}
                        >
                            {option.label}
                        </option>
                    ))}
                </select>
            );
    }
}

function NumberPropertyInput({
    property,
    value,
    onChange,
    disabled,
}: Props & { disabled: boolean }) {
    const [draft, setDraft] = useState<string | null>(null);
    const displayedValue = draft ?? (
        typeof value === "number" ? String(Number(value.toFixed(2))) : String(value ?? "")
    );

    return (
        <input
            className="property-input"
            type="number"
            min={property.type === "number" ? property.min : undefined}
            max={property.type === "number" ? property.max : undefined}
            step={property.type === "number" ? property.step : undefined}
            value={displayedValue}
            disabled={disabled}
            onFocus={() => setDraft(displayedValue)}
            onBlur={() => setDraft(null)}
            onChange={event => {
                const next = event.target.value;
                setDraft(next);
                if (next !== "" && Number.isFinite(Number(next))) {
                    onChange(Number(next));
                }
            }}
        />
    );
}
