import { Children, createContext, isValidElement, useContext, useId, type ComponentProps, type ReactNode } from 'react'
import { cx } from './render'

type FieldState = { controlId: string; descriptionId: string | undefined; errorId: string | undefined; invalid: boolean; disabled: boolean }
const FieldContext = /* @__PURE__ */ createContext<FieldState | null>(null)

export type FieldProps = ComponentProps<'div'> & {
  /** The value was refused: the control gets `aria-invalid` and the error colour. */
  invalid?: boolean
  disabled?: boolean
  /** `horizontal` puts a checkbox, radio or switch beside its label. */
  orientation?: 'vertical' | 'horizontal'
}

/**
 * One labelled control. Put a FieldLabel, the control (Input, Textarea, NativeSelect, Checkbox,
 * Radio, Switch) and, as direct children, a FieldDescription and a FieldError inside: the Field
 * wires the label, the hint and the error to the control, on the server too.
 */
export function Field({ invalid = false, disabled = false, orientation = 'vertical', children, ...props }: FieldProps) {
  const id = useId()
  const parts = Children.toArray(children).filter(isValidElement)
  const has = (part: unknown) => parts.some((child) => child.type === part)
  const state: FieldState = {
    controlId: `${id}-control`,
    descriptionId: has(FieldDescription) ? `${id}-description` : undefined,
    errorId: has(FieldError) ? `${id}-error` : undefined,
    invalid,
    disabled,
  }
  return (
    <div
      {...props}
      data-slot="field"
      data-orientation={orientation}
      data-invalid={invalid ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
    >
      <FieldContext value={state}>{children}</FieldContext>
    </div>
  )
}

type ControlProps = {
  id?: string | undefined
  disabled?: boolean | undefined
  'aria-describedby'?: string | undefined
  'aria-invalid'?: ComponentProps<'input'>['aria-invalid']
}
/** The id and ARIA links a control takes from its Field. A control's own props win. */
function useControl<P extends ControlProps>(props: P): P {
  const field = useContext(FieldContext)
  if (!field) return props
  return {
    ...props,
    id: props.id ?? field.controlId,
    disabled: props.disabled ?? (field.disabled || undefined),
    'aria-describedby': cx(props['aria-describedby'], field.descriptionId, field.invalid ? field.errorId : undefined),
    'aria-invalid': props['aria-invalid'] ?? (field.invalid || undefined),
  }
}

export function FieldLabel({ children, ...props }: ComponentProps<'label'>) {
  const field = useContext(FieldContext)
  return (
    <label htmlFor={field?.controlId} {...props} data-slot="field-label">
      {children}
    </label>
  )
}
/** A hint under the control. A direct child of its Field. */
export function FieldDescription(props: ComponentProps<'p'>) {
  const field = useContext(FieldContext)
  return <p id={field?.descriptionId} {...props} data-slot="field-description" />
}
/** Why the value was refused, next to the control and read out at once. A direct child of its Field; renders nothing when empty. */
export function FieldError({ children, ...props }: ComponentProps<'p'>) {
  const field = useContext(FieldContext)
  if (children === undefined || children === null || children === false || children === '') return null
  return (
    <p id={field?.errorId} role="alert" {...props} data-slot="field-error">
      {children}
    </p>
  )
}
/** Fields of one form, stacked with the same gap. */
export function FieldGroup(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="field-group" />
}
/** Related checkboxes or radios under one question (the FieldLegend). */
export function FieldSet(props: ComponentProps<'fieldset'>) {
  return <fieldset {...props} data-slot="field-set" />
}
export function FieldLegend(props: ComponentProps<'legend'>) {
  return <legend {...props} data-slot="field-legend" />
}

/** A text field. 16 px text, so phones don't zoom in on focus. */
export function Input(props: ComponentProps<'input'>) {
  return <input {...useControl(props)} data-slot="input" />
}
export function Textarea(props: ComponentProps<'textarea'>) {
  return <textarea {...useControl(props)} data-slot="textarea" />
}
/** The system's own checkbox, restyled: keyboard, forms and screen readers work as always. */
export function Checkbox(props: Omit<ComponentProps<'input'>, 'type'>) {
  return <input {...useControl(props)} type="checkbox" data-slot="checkbox" />
}
export function Radio(props: Omit<ComponentProps<'input'>, 'type'>) {
  return <input {...useControl(props)} type="radio" data-slot="radio" />
}
/** An on/off setting that applies at once: a checkbox announced as a switch. */
export function Switch(props: Omit<ComponentProps<'input'>, 'type' | 'role'>) {
  return <input {...useControl(props)} type="checkbox" role="switch" data-slot="switch" />
}

export type NativeSelectProps = ComponentProps<'select'> & { children?: ReactNode }
/** The system's own select: on a phone it opens the platform's picker, which no custom list beats. `className` goes on the wrapper. */
export function NativeSelect({ className, children, ...props }: NativeSelectProps) {
  return (
    <span data-slot="native-select" className={className}>
      <select {...useControl(props)} data-slot="native-select-control">
        {children}
      </select>
      <span data-slot="native-select-icon" aria-hidden="true" />
    </span>
  )
}
