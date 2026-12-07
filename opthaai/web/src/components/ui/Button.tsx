/**
 * Button and ButtonLink (a react-router Link styled as a button).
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
  'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors duration-150 select-none ' +
  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ' +
  'disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60'

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-brand-700 text-white shadow-sm hover:bg-brand-800 active:bg-brand-900',
  secondary: 'bg-navy-900 text-white shadow-sm hover:bg-navy-800 active:bg-navy-950',
  outline: 'border border-navy-200 bg-white text-navy-900 hover:border-navy-300 hover:bg-navy-50',
  ghost: 'text-navy-800 hover:bg-navy-50 hover:text-navy-950',
  danger: 'bg-risk-likely text-white shadow-sm hover:bg-red-800',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3 text-sm',
  md: 'min-h-11 px-4.5 text-[0.95rem]',
  lg: 'min-h-13 px-6 text-base',
}

/** Class string of a button, for custom elements that should look like one. */
export function buttonClasses({ variant = 'primary', size = 'md', block }: ButtonStyleProps = {}): string {
  return cn(base, variants[variant], sizes[size], block && 'w-full')
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyleProps {
  leftIcon?: ReactNode
  rightIcon?: ReactNode
  /** Shows a spinner and disables the button. */
  loading?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variant,
  size,
  block,
  leftIcon,
  rightIcon,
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
      {loading ? <Spinner size={18} label="" /> : leftIcon}
      {children}
      {rightIcon}
    </button>
  )
}

export interface ButtonLinkProps extends LinkProps, ButtonStyleProps {
  leftIcon?: ReactNode
  rightIcon?: ReactNode
}

/** Internal navigation link that looks like a button. */
export function ButtonLink({ variant, size, block, leftIcon, rightIcon, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={cn(buttonClasses({ variant, size, block }), className)} {...rest}>
      {leftIcon}
      {children}
      {rightIcon}
    </Link>
  )
}

export interface ButtonAnchorProps extends AnchorHTMLAttributes<HTMLAnchorElement>, ButtonStyleProps {
  leftIcon?: ReactNode
  rightIcon?: ReactNode
}

/** External link (or download) that looks like a button. */
export function ButtonAnchor({ variant, size, block, leftIcon, rightIcon, className, children, ...rest }: ButtonAnchorProps) {
  return (
    <a className={cn(buttonClasses({ variant, size, block }), className)} {...rest}>
      {leftIcon}
      {children}
      {rightIcon}
    </a>
  )
}
