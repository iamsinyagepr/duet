import { type ReactNode, useState, useEffect } from "react";
import { MdClose, MdAdd } from "react-icons/md";
import { readCondition, type ConditionModel, writeCondition, type Clause, describeCondition, COMPARE_OPS, type CompareOp, compareWords } from "../../../../lib/studio/conditions";
import { expressionError } from "../../../../lib/studio/sourceEdits";
import StudioSelect, { type SelectOption } from "../../../../components/studio/StudioSelect";
import type { Driver } from "../../../../components/studio/VisualFields";
import type { ConditionData } from "../../../../components/studio/ConditionCard";
import { SCREENS } from "../../../constants/studio/condition-card/index";
import { plainValue } from "../../../functions/studio/condition-card/index";

/**
 * A condition card on the property canvas: tests joined by "all of" (&&) or
 * "any of" (||), chosen from the screen sizes, the current page, this
 * component's states and options, and the data in scope. Linking it to
 * properties makes each one `condition ? value : …`; changing it here
 * changes it in every property it drives.
 */
export function ConditionCard({
  condition,
  drivers,
  routes,
  data,
  drives,
  readOnly,
  handle,
  onChange,
  onRemove,
}: {
  condition: string;
  drivers: Driver[];
  /** Route tokens: cart, checkout… */
  routes: string[];
  data: ConditionData[];
  /** How many properties it drives. */
  drives: number;
  readOnly: boolean;
  handle?: ReactNode;
  onChange: (condition: string) => void;
  onRemove: () => void;
}) {
  const model = readCondition(condition);
  const [draft, setDraft] = useState(condition);
  useEffect(() => setDraft(condition), [condition]);
  const write = (next: ConditionModel) => onChange(writeCondition(next));

  /** What a ref holds: "boolean", "number", "string" (with its values, for an enum). */
  const kindOf = (ref: string): { kind: "boolean" | "number" | "string"; values?: string[] } => {
    const driver = drivers.find((item) => item.ref === ref);
    if (driver)
      return /Bool/.test(driver.type)
        ? { kind: "boolean" }
        : /Number/.test(driver.type)
          ? { kind: "number" }
          : { kind: "string", values: driver.values };
    const type = data.find((item) => item.ref === ref)?.type ?? "";
    return /^boolean/.test(type) ? { kind: "boolean" } : /^number/.test(type) ? { kind: "number" } : { kind: "string" };
  };
  const tests: SelectOption[] = [
    ...SCREENS.map(([size, label]) => ({ value: "screen:" + size, label, group: "Screen" })),
    ...routes.map((route) => ({ value: "route:Route." + route, label: "On the " + route + " page", group: "Page" })),
    ...drivers.map((driver) => ({
      value: (/Bool/.test(driver.type) ? "flag:" : "compare:") + driver.ref,
      label: /Bool/.test(driver.type) ? driver.ref + " is on" : driver.ref + " is…",
      group: "States and options",
    })),
    ...data.map((item) => ({
      value: (/^boolean/.test(item.type) ? "flag:" : "compare:") + item.ref,
      label: /^boolean/.test(item.type) ? item.ref : item.ref + " is…",
      hint: item.type.replace(/ \| null$/, ""),
      group: "Data",
    })),
  ];
  const testValue = (clause: Clause) =>
    clause.kind === "screen"
      ? "screen:" + clause.size
      : clause.kind === "route"
        ? "route:" + clause.route
        : (clause.kind === "flag" ? "flag:" : "compare:") + clause.ref;
  const clauseFor = (value: string): Clause => {
    const [kind, name] = value.split(/:(.*)/s);
    if (kind === "screen") return { kind: "screen", size: name as "isMobile", not: false };
    if (kind === "route") return { kind: "route", route: name, not: false };
    if (kind === "flag") return { kind: "flag", ref: name, not: false };
    const type = kindOf(name);
    const driver = drivers.find((item) => item.ref === name);
    return {
      kind: "compare",
      ref: name,
      op: type.kind === "number" ? ">" : "==",
      value: type.values?.[0] ?? driver?.initial ?? (type.kind === "number" ? "0" : '""'),
    };
  };
  const replace = (index: number, clause: Clause) =>
    model && write({ ...model, clauses: model.clauses.map((item, at) => (at === index ? clause : item)) });
  // A test that isn't in the lists (written in code) still shows as itself.
  const withCurrent = (clause: Clause): SelectOption[] =>
    tests.some((option) => option.value === testValue(clause))
      ? tests
      : [{ value: testValue(clause), label: testValue(clause).replace(/^\w+:/, ""), group: "In use" }, ...tests];

  return (
    <div className="studio-decl is-condition studio-condition">
      <div className="studio-decl-head">
        {handle}
        <span className="studio-decl-kind">Condition</span>
        <span className="studio-decl-type">{drives ? `drives ${drives}` : "not linked"}</span>
        {!readOnly && (
          <button
            type="button"
            className="studio-icon-button"
            aria-label="Remove condition"
            title={drives ? "Unlink it from every property and remove it" : "Remove"}
            onClick={onRemove}
          >
            <MdClose aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="studio-condition-summary" title={condition}>
        When <strong>{describeCondition(condition)}</strong>
      </p>
      {model ? (
        <div className="studio-condition-clauses">
          {model.clauses.length > 1 && (
            <StudioSelect
              label="Join tests"
              value={model.join}
              disabled={readOnly}
              options={[
                { value: "&&", label: "All of these" },
                { value: "||", label: "Any of these" },
              ]}
              onChange={(join) => write({ ...model, join: join as "&&" | "||" })}
            />
          )}
          {model.clauses.map((clause, index) => {
            const type = clause.kind === "compare" ? kindOf(clause.ref) : undefined;
            return (
              <div key={index} className="studio-condition-clause">
                <StudioSelect
                  label={"Test " + (index + 1)}
                  className="studio-condition-test"
                  value={testValue(clause)}
                  options={withCurrent(clause)}
                  disabled={readOnly}
                  onChange={(value) => replace(index, clauseFor(value))}
                />
                {clause.kind === "compare" ? (
                  <>
                    <StudioSelect
                      label="Comparison"
                      className="studio-condition-op"
                      value={clause.op}
                      disabled={readOnly}
                      options={(type?.kind === "number" ? COMPARE_OPS : (["==", "!="] as CompareOp[])).map((op) => ({ value: op, label: compareWords(op) }))}
                      onChange={(op) => replace(index, { ...clause, op: op as CompareOp })}
                    />
                    {type?.values ? (
                      <StudioSelect
                        label="Value"
                        value={clause.value}
                        disabled={readOnly}
                        options={type.values.map((value) => ({ value, label: plainValue(value) }))}
                        onChange={(value) => replace(index, { ...clause, value })}
                      />
                    ) : (
                      <input
                        className="studio-visual-input studio-condition-value"
                        aria-label="Value"
                        type={type?.kind === "number" ? "number" : "text"}
                        defaultValue={plainValue(clause.value)}
                        key={clause.value}
                        readOnly={readOnly}
                        onBlur={(event) =>
                          replace(index, {
                            ...clause,
                            value: type?.kind === "number" ? String(Number(event.target.value) || 0) : JSON.stringify(event.target.value),
                          })
                        }
                        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
                      />
                    )}
                  </>
                ) : (
                  <StudioSelect
                    label="Is or isn't"
                    className="studio-condition-op"
                    value={clause.not ? "not" : "is"}
                    disabled={readOnly}
                    options={[
                      { value: "is", label: "yes" },
                      { value: "not", label: "no" },
                    ]}
                    onChange={(value) => replace(index, { ...clause, not: value === "not" })}
                  />
                )}
                {!readOnly && model.clauses.length > 1 && (
                  <button
                    type="button"
                    className="studio-icon-button"
                    aria-label={"Remove test " + (index + 1)}
                    title="Remove test"
                    onClick={() => write({ ...model, clauses: model.clauses.filter((_, at) => at !== index) })}
                  >
                    <MdClose aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
          {!readOnly && model.clauses.length < 8 && (
            <button
              type="button"
              className="studio-visual-add"
              onClick={() => write({ ...model, clauses: [...model.clauses, { kind: "screen", size: "isMobile", not: false }] })}
            >
              <MdAdd aria-hidden="true" /> Add a test
            </button>
          )}
        </div>
      ) : (
        // Written some other way: edit it as an expression.
        <input
          className="studio-visual-input studio-condition-code"
          aria-label="Condition"
          value={draft}
          readOnly={readOnly}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            if (draft !== condition && !expressionError(draft)) onChange(draft);
            else setDraft(condition);
          }}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
      )}
    </div>
  );
}

export default ConditionCard;
