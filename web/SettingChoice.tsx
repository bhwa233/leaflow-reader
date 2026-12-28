import { useId } from "react";

export function SettingChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <div className="choice-row">
      <span id={name}>{label}</span>
      <div role="radiogroup" aria-labelledby={name}>
        {options.map(([id, title]) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              value={id}
              checked={value === id}
              onChange={() => onChange(id)}
            />
            <span>{title}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
