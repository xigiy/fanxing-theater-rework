/** 轻量 UI 工具：弹窗、提示、确认、导入进度 */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface ModalOptions {
  kicker?: string;
  title: string;
  body: HTMLElement | string;
  footer?: HTMLElement | string;
  size?: 'md' | 'lg' | 'sm';
  onClose?: () => void;
}

export interface ModalHandle {
  root: HTMLDivElement;
  close: () => void;
}

let openCount = 0;

export function openModal(opts: ModalOptions): ModalHandle {
  const root = el('div', 'modal-backdrop');
  root.dataset.open = '1';
  const modal = el('div', `modal modal-${opts.size ?? 'md'}`);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', opts.title);

  const head = el('header', 'modal-head');
  const titles = el('div', 'modal-titles');
  if (opts.kicker) titles.appendChild(el('span', 'eyebrow', opts.kicker));
  titles.appendChild(el('h3', '', opts.title));
  const closeBtn = el('button', 'modal-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭');
  head.append(titles, closeBtn);

  const body = el('div', 'modal-body');
  if (typeof opts.body === 'string') body.innerHTML = opts.body;
  else body.appendChild(opts.body);

  modal.appendChild(head);
  modal.appendChild(body);

  if (opts.footer) {
    const foot = el('footer', 'modal-foot');
    if (typeof opts.footer === 'string') foot.innerHTML = opts.footer;
    else foot.appendChild(opts.footer);
    modal.appendChild(foot);
  }

  root.appendChild(modal);
  document.getElementById('modal-root')?.appendChild(root);
  openCount++;
  document.body.classList.add('modal-open');

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    openCount = Math.max(0, openCount - 1);
    if (!openCount) document.body.classList.remove('modal-open');
    opts.onClose?.();
  };

  closeBtn.addEventListener('click', close);
  root.addEventListener('click', (e) => {
    if (e.target === root) close();
  });
  document.addEventListener('keydown', onKey, true);

  window.setTimeout(() => closeBtn.focus({ preventScroll: true }), 30);

  return { root, close };
}

export function isModalOpen(): boolean {
  return openCount > 0;
}

export function confirmDialog(
  message: string,
  opts: { title?: string; confirmText?: string; cancelText?: string; danger?: boolean } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    const body = el('div', 'confirm-body');
    body.innerHTML = `<p>${escapeHtml(message)}</p>`;
    const footer = el('div', 'modal-actions');
    const cancel = el('button', 'btn ghost', opts.cancelText ?? '取消');
    cancel.type = 'button';
    const ok = el('button', `btn ${opts.danger ? 'danger' : 'primary'}`, opts.confirmText ?? '确定');
    ok.type = 'button';
    footer.append(cancel, ok);

    let result = false;
    const handle = openModal({
      kicker: 'CONFIRM',
      title: opts.title ?? '请确认',
      body,
      footer,
      size: 'sm',
      onClose: () => resolve(result),
    });
    cancel.addEventListener('click', () => handle.close());
    ok.addEventListener('click', () => {
      result = true;
      handle.close();
    });
  });
}

type ToastKind = 'info' | 'ok' | 'warn' | 'error';

export function toast(message: string, kind: ToastKind = 'info', ms = 3400): void {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const node = el('div', `toast toast-${kind}`);
  const dot = el('i', 'toast-dot');
  node.append(dot, el('span', '', message));
  root.appendChild(node);
  requestAnimationFrame(() => node.classList.add('show'));
  window.setTimeout(() => {
    node.classList.remove('show');
    window.setTimeout(() => node.remove(), 300);
  }, ms);
}

export interface ProgressOverlay {
  update: (p: { phase: string; done: number; total: number; label: string }) => void;
  close: () => void;
}

export function progressOverlay(title: string): ProgressOverlay {
  const root = el('div', 'progress-overlay');
  const card = el('div', 'progress-card');

  const kicker = el('span', 'eyebrow', 'IMPORT / 导入');
  const h = el('h3', '', title);
  const label = el('p', 'progress-label', '准备中…');
  const bar = el('div', 'progress-bar');
  const fill = el('i');
  bar.appendChild(fill);
  const meta = el('div', 'progress-meta');
  const pct = el('span', '', '0%');
  const count = el('span', '', '');
  meta.append(pct, count);

  const note = el('p', 'progress-note', '导入期间请保持此页面打开。素材会缓存在本机浏览器中。');

  card.append(kicker, h, label, bar, meta, note);
  root.appendChild(card);
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('show'));

  return {
    update(p) {
      const total = Math.max(1, p.total);
      const percent = Math.min(100, Math.round((p.done / total) * 100));
      fill.style.width = `${percent}%`;
      pct.textContent = `${percent}%`;
      count.textContent = `${Math.min(p.done, p.total)} / ${p.total}`;
      label.textContent = p.label;
      if (p.phase === 'done') {
        label.textContent = '整理节目单…';
        fill.style.width = '100%';
        pct.textContent = '100%';
      }
    },
    close() {
      root.classList.remove('show');
      window.setTimeout(() => root.remove(), 350);
    },
  };
}

export function bindRangeFill(input: HTMLInputElement): void {
  const paint = () => {
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const value = Number(input.value);
    const p = ((value - min) / (max - min)) * 100;
    input.style.setProperty('--fill', `${p}%`);
  };
  input.addEventListener('input', paint);
  paint();
}
