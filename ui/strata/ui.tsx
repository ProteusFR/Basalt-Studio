/* Adapted from Strata app/host. See licenses/Strata.txt. */
import type { AriaAttributes, CSSProperties, ReactNode } from 'react'
const cx = (...classes) => classes.filter(Boolean).join(' ')
export function tr(value, args = []) {
  return typeof value === 'string' && args.length ? value.replace(/\{(\d+)\}/g, (_, i) => args[i]) : value
}
export type IconName = 'pause' | 'play' | 'activity' | 'arrow-up' | 'plus' | 'shield' | 'computer'
// Authored for the shell: see docs/design-system-notes.md.
 | 'panel' | 'search' | 'sliders' | 'folder' | 'folder-plus' | 'file' | 'ellipsis' | 'pencil' | 'pin' | 'quote' | 'x' | 'attach' | 'bolt' | 'branch' | 'chat' | 'check' | 'chevron' | 'clock' | 'copy' | 'cpu' | 'disk' | 'download' | 'error' | 'experts' | 'gauge' | 'gpu' | 'image' | 'info' | 'expand' | 'contract' | 'layers' | 'models' | 'skills' | 'engine' | 'family-qwen' | 'model-file' | 'link' | 'memory' | 'mic' | 'moon' | 'new-chat' | 'refresh' | 'send' | 'settings' | 'stop' | 'sun' | 'thermometer' | 'thinking' | 'tool' | 'trash' | 'warning';
export function Icon({ name, size, className, style, }: {
    name: IconName;
    size?: number;
    className?: string;
    style?: CSSProperties;
}) {
    return (<svg className={cx('st-icon', className)} style={{ width: size, height: size, ...style }} aria-hidden="true" focusable="false">
      <use href={`#i-${name}`}/>
    </svg>);
}
/* ------------------------------------------------------------------ button */
type BtnProps = AriaAttributes & {
    children?: ReactNode;
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
    size?: 'sm' | 'md' | 'lg';
    icon?: IconName;
    iconRight?: IconName;
    block?: boolean;
    title?: string;
    disabled?: boolean;
    active?: boolean;
    type?: 'button' | 'submit';
    onClick?: () => void;
    className?: string;
};
export function Btn({ children, variant = 'secondary', size = 'md', icon, iconRight, block, title, disabled, active, type = 'button', onClick, className, ...aria }: BtnProps) {
    return (<button {...aria} type={type} title={tr(title)} disabled={disabled} onClick={onClick} className={cx('st-btn', `st-btn--${variant}`, size === 'sm' && 'st-btn--sm', size === 'lg' && 'st-btn--lg', block && 'st-btn--block', active && 'st-btn--active', className)}>
      {tr(icon ? <Icon name={icon}/> : null)}
      {tr(children)}
      {tr(iconRight ? <Icon name={iconRight}/> : null)}
    </button>);
}
export function IconBtn({ name, title, onClick, disabled, active, size = 19, }: {
    name: IconName;
    title: string;
    onClick?: () => void;
    disabled?: boolean;
    /** Renders in the pressed state — used by the sidebar's search toggle. */
    active?: boolean;
    size?: number;
}) {
    return (<button type="button" className={cx('st-btn st-btn--icon', active && 'is-on')} aria-pressed={active} title={tr(title)} aria-label={tr(title)} onClick={onClick} disabled={disabled}>
      <Icon name={name} size={size}/>
    </button>);
}
/* ------------------------------------------------------------------- panel */
