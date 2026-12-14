/**
 * Button, ButtonLink (a react-router Link styled as a button) and
 * ButtonAnchor (an external link or download styled as a button).
 *
 * Square-ish (3px corners), 1.5px border, Atkinson Hyperlegible Next bold.
 * primary (and secondary, the same look): ink fill, white text.
 * outline: ink border on white. ghost: a text button (blue, underlined, no
 * box). danger: red fill. aria-pressed="true" turns any of them blue
 * (the pressed "Heatmap shown" toggle). Focus: a 3px ink outline, also on
 * links styled as buttons (not the yellow link focus).
 *
 * Use one primary button per screen region; secondary actions are ghost
 * (text) buttons or links. No icons: `leftIcon` and `rightIcon` are kept in
 * the props so older callers compile, and are not rendered.
 * By Dr. Saad Islam
 */
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { cn } from '../../lib/cn.ts'
import { Spinner } from './Spinner.tsx'

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonStyleProps {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Full width. */
  block?: boolean
}

const base =
  'inline-flex items-center justify-center gap-2 rounded-ctl border-[1.5px] font-sans leading-tight text-center select-none ' +
  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:outline-solid focus-visible:[box-shadow:none] ' +
  'aria-pressed:border-link aria-pressed:bg-link aria-pressed:text-white aria-pressed:hover:border-link-hover aria-pressed:hover:bg-link-hover ' +
  'disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60'

const boxed = 'no-underline'

const variants: Record<ButtonVariant, string> = {
  primary: `${boxed} border-ink bg-ink text-white hover:border-ink-hover hover:bg-ink-hover hover:text-white`,
  secondary: `${boxed} border-ink bg-ink text-white hover:border-ink-hover hover:bg-ink-hover hover:text-white`,
  outline: `${boxed} border-ink bg-paper text-ink hover:bg-paper-2 hover:text-ink`,
  ghost:
    'border-transparent bg-transparent text-link underline underline-offset-[0.18em] hover:text-link-hover hover:decoration-2',
  danger: `${boxed} border-risk-likely bg-risk-likely text-white hover:border-ink hover:bg-ink hover:text-white`,
}

/** Height and text size per size; boxed buttons add their side padding. */
const sizes: Record<ButtonSize, { box: string; pad: string }> = {
  sm: { box: 'min-h-9 text-[0.875rem]', pad: 'px-3' },
  md: { box: 'min-h-11 text-[0.9375rem]', pad: 'px-4.5' },
  lg: { box: 'min-h-12 text-base', pad: 'px-6' },
}

/** Class string of a button, for custom elements that should look like one. */
export function buttonClasses({ variant = 'primary', size = 'md', block }: ButtonStyleProps = {}): string {
  const ghost = variant === 'ghost'
  return cn(
    base,
    variants[variant],
    sizes[size].box,
    ghost ? 'px-0' : sizes[size].pad,
    ghost || size === 'sm' ? 'font-semibold' : 'font-bold',
    block && 'w-full',
  )
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyleProps {
  /** @deprecated Not rendered (no icons on buttons). Remove it at the call site. */
  leftIcon?: ReactNode
  /** @deprecated Not rendered (no icons on buttons). Remove it at the call site. */
  rightIcon?: ReactNode
  /** Shows a spinner and disables the button. */
  loading?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variant,
  size,
  block,
  leftIcon: _leftIcon,
  rightIcon: _rightIcon,
  loading,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonClasses({ variant, size, block }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner label="" /> : null}
      {children}
    </button>
  )
}

export interface ButtonLinkProps extends LinkProps, ButtonStyleProps {
  /** @deprecated Not rendered (no icons on buttons). Remove it at the call site. */
  leftIcon?: ReactNode
  /** @deprecated Not rendered (no icons on buttons). Remove it at the call site. */
  rightIcon?: ReactNode
}

/** Internal navigation link that looks like a button. */
export function ButtonLink({ variant, size, block, leftIcon: _l, rightIcon: _r, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={cn(buttonClasses({ variant, size, block }), className)} {...rest}>
      {children}
    </Link>
  )
}

export interface ButtonAnchorProps extends AnchorHTMLAttributes<HTMLAnchorElement>, ButtonStyleProps {
  /** @deprecated Not rendered (no icons on buttons). Remove it at the call site. */
  leftIcon?: ReactNode
  /** @deprecated Not rendered (no icons on buttons). Remove it at the call site. */
  rightIcon?: ReactNode
}

/** External link (or download) that looks like a button. */
export function ButtonAnchor({ variant, size, block, leftIcon: _l, rightIcon: _r, className, children, ...rest }: ButtonAnchorProps) {
  return (
    <a className={cn(buttonClasses({ variant, size, block }), className)} {...rest}>
      {children}
    </a>
  )
}
