'use client';

import { useId, useRef, useState } from 'react';
import {
  TextBold20Regular,
  TextItalic20Regular,
  TextUnderline20Regular,
  TextBulletList20Regular,
  TextNumberListLtr20Regular,
  Link20Regular,
} from '@fluentui/react-icons';
import { cn } from '@/lib/utils';

/**
 * Ο κοινός editor κειμένου της εφαρμογής (bold / italic / underline / λίστες /
 * σύνδεσμος). Βγήκε από το email composer, που τον είχε πρώτο.
 *
 * Ο contentEditable είναι ΜΗ ελεγχόμενος: αν του ξαναγράφαμε το innerHTML σε
 * κάθε πλήκτρο, ο δρομέας θα πήγαινε στην αρχή. Το αρχικό περιεχόμενο μπαίνει
 * μία φορά, και μετά μιλάει μόνο προς τα έξω με το `onChange`.
 *
 * Το HTML που βγάζει ΔΕΝ είναι έμπιστο: κάθε server action το περνά από το
 * `sanitizeRichText` (lib/rich-text.ts) πριν το αποθηκεύσει.
 */
export function RichTextEditor({
  defaultValue = '',
  onChange,
  placeholder,
  disabled = false,
  minHeight = 140,
  ariaLabel,
  autoFocus = false,
  className,
}: {
  /** Αρχικό HTML. Διαβάζεται μία φορά, στο πρώτο render. */
  defaultValue?: string;
  /** `html` για αποθήκευση, `plain` για ελέγχους μήκους στον γονέα. */
  onChange: (html: string, plain: string) => void;
  placeholder?: string;
  disabled?: boolean;
  minHeight?: number;
  ariaLabel: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const initial = useRef(defaultValue);
  const [isEmpty, setIsEmpty] = useState(() => defaultValue.replace(/<[^>]*>/g, '').trim().length === 0);
  const toolbarId = useId();

  function emit() {
    const el = ref.current;
    if (!el) return;
    const plain = (el.textContent ?? '').trim();
    setIsEmpty(plain.length === 0);
    // Ο άδειος contentEditable κρατά `<br>` ή `<p><br></p>` — μην τα στείλεις
    // για αποθήκευση, ο γονέας θα τα έβλεπε ως περιεχόμενο.
    onChange(plain.length === 0 ? '' : el.innerHTML, plain);
  }

  function exec(command: string, value?: string) {
    if (disabled) return;
    ref.current?.focus();
    document.execCommand(command, false, value);
    emit();
  }

  function insertLink() {
    const url = window.prompt('URL συνδέσμου:', 'https://');
    if (url) exec('createLink', url);
  }

  return (
    <div className={className}>
      <div
        id={toolbarId}
        role="toolbar"
        aria-label="Μορφοποίηση κειμένου"
        aria-controls={`${toolbarId}-editor`}
        className="flex items-center gap-0.5 rounded-t-md border border-b-0 border-fluent-neutral-20 bg-fluent-neutral-4 px-2 h-9"
      >
        <ToolbarBtn onClick={() => exec('bold')} title="Έντονα (Ctrl+B)" disabled={disabled}>
          <TextBold20Regular />
        </ToolbarBtn>
        <ToolbarBtn onClick={() => exec('italic')} title="Πλάγια (Ctrl+I)" disabled={disabled}>
          <TextItalic20Regular />
        </ToolbarBtn>
        <ToolbarBtn onClick={() => exec('underline')} title="Υπογράμμιση (Ctrl+U)" disabled={disabled}>
          <TextUnderline20Regular />
        </ToolbarBtn>
        <span className="mx-1 h-5 w-px bg-black/10" />
        <ToolbarBtn onClick={() => exec('insertUnorderedList')} title="Λίστα με κουκκίδες" disabled={disabled}>
          <TextBulletList20Regular />
        </ToolbarBtn>
        <ToolbarBtn onClick={() => exec('insertOrderedList')} title="Αριθμημένη λίστα" disabled={disabled}>
          <TextNumberListLtr20Regular />
        </ToolbarBtn>
        <ToolbarBtn onClick={insertLink} title="Σύνδεσμος" disabled={disabled}>
          <Link20Regular />
        </ToolbarBtn>
      </div>

      <div className="relative">
        {isEmpty && placeholder && (
          <span
            aria-hidden
            className="pointer-events-none absolute left-3 top-2 text-sm text-fluent-neutral-50"
          >
            {placeholder}
          </span>
        )}
        <div
          id={`${toolbarId}-editor`}
          ref={ref}
          contentEditable={!disabled}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          tabIndex={0}
          autoFocus={autoFocus}
          onInput={emit}
          onBlur={emit}
          style={{ minHeight }}
          className={cn(
            'prose prose-sm max-w-none overflow-y-auto rounded-b-md border border-fluent-neutral-20 px-3 py-2 text-sm text-fluent-neutral-90',
            'focus:border-fluent-blue-500 focus:outline-none focus:ring-2 focus:ring-fluent-blue-100',
            disabled && 'bg-fluent-neutral-4 text-fluent-neutral-50',
          )}
          dangerouslySetInnerHTML={{ __html: initial.current }}
        />
      </div>
    </div>
  );
}

function ToolbarBtn({
  onClick,
  children,
  title,
  disabled,
}: {
  onClick: () => void;
  children: React.ReactNode;
  title: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      // Χωρίς αυτό ο contentEditable χάνει την επιλογή πριν τρέξει η εντολή.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={title}
      aria-label={title}
      disabled={disabled}
      className="flex h-7 w-7 items-center justify-center rounded text-fluent-neutral-80 hover:bg-black/5 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
