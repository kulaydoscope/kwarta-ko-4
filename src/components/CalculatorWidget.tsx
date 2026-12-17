import { useCallback, useEffect, useRef, useState } from 'react';
import { Calculator, Check, Copy, Delete, Maximize2, Minimize2, X } from 'lucide-react';
import { evaluateCalculator, type CalcOperator } from '../shared/finance.ts';

type WidgetMode = 'closed' | 'minimized' | 'open';

export function CalculatorWidget() {
  const [mode, setMode] = useState<WidgetMode>('closed');
  const [display, setDisplay] = useState('0');
  const [stored, setStored] = useState<number | null>(null);
  const [operator, setOperator] = useState<CalcOperator | null>(null);
  const [waitingNext, setWaitingNext] = useState(false);
  const [expression, setExpression] = useState('');
  const [copied, setCopied] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const inputDigit = useCallback(
    (digit: string) => {
      setDisplay((curr) => {
        if (curr === 'Error' || waitingNext) {
          setWaitingNext(false);
          return digit;
        }
        if (curr.replace(/[-.]/g, '').length >= 13) return curr;
        return curr === '0' ? digit : curr + digit;
      });
    },
    [waitingNext],
  );

  const inputDecimal = useCallback(() => {
    setDisplay((curr) => {
      if (curr === 'Error' || waitingNext) {
        setWaitingNext(false);
        return '0.';
      }
      if (curr.includes('.')) return curr;
      return `${curr}.`;
    });
  }, [waitingNext]);

  const clearAll = useCallback(() => {
    setDisplay('0');
    setStored(null);
    setOperator(null);
    setWaitingNext(false);
    setExpression('');
  }, []);

  const deleteLast = useCallback(() => {
    setDisplay((curr) => {
      if (curr === 'Error' || waitingNext) return '0';
      if (curr.length <= 1 || (curr.length === 2 && curr.startsWith('-'))) return '0';
      return curr.slice(0, -1);
    });
  }, [waitingNext]);

  const opSymbol = (op: CalcOperator) => (op === '*' ? '×' : op === '/' ? '÷' : op === '-' ? '−' : '+');

  const chooseOperator = useCallback(
    (nextOp: CalcOperator) => {
      const currentVal = Number(display);
      if (display === 'Error' || !Number.isFinite(currentVal)) {
        clearAll();
        return;
      }

      if (stored !== null && operator && !waitingNext) {
        const res = evaluateCalculator(stored, operator, currentVal);
        if (res === 'Error') {
          setDisplay('Error');
          setStored(null);
          setOperator(null);
          setExpression('');
          setWaitingNext(true);
          return;
        }
        setDisplay(String(res));
        setStored(res);
        setExpression(`${res} ${opSymbol(nextOp)}`);
      } else {
        setStored(currentVal);
        setExpression(`${currentVal} ${opSymbol(nextOp)}`);
      }
      setOperator(nextOp);
      setWaitingNext(true);
    },
    [clearAll, display, operator, stored, waitingNext],
  );

  const commitEquals = useCallback(() => {
    if (stored === null || !operator) return;
    const currentVal = Number(display);
    if (!Number.isFinite(currentVal)) return;
    const res = evaluateCalculator(stored, operator, currentVal);
    setExpression(`${stored} ${opSymbol(operator)} ${currentVal} =`);
    if (res === 'Error') {
      setDisplay('Error');
      setStored(null);
      setOperator(null);
      setWaitingNext(true);
      return;
    }
    setDisplay(String(res));
    setStored(null);
    setOperator(null);
    setWaitingNext(true);
  }, [display, operator, stored]);

  // Scoped keyboard shortcuts when focus is inside the calculator panel
  useEffect(() => {
    const el = panelRef.current;
    if (!el || mode !== 'open') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        inputDigit(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        inputDecimal();
      } else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
        e.preventDefault();
        chooseOperator(e.key);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        commitEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        deleteLast();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setMode('minimized');
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        clearAll();
      }
    };
    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  }, [chooseOperator, clearAll, commitEquals, deleteLast, inputDecimal, inputDigit, mode]);

  const copyResult = async () => {
    if (display === 'Error') return;
    try {
      await navigator.clipboard.writeText(display);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore unavailable clipboard in restricted contexts.
    }
  };

  if (mode === 'closed') {
    return (
      <button
        type="button"
        onClick={() => setMode('open')}
        aria-label="Open calculator"
        className="fixed bottom-20 right-4 z-30 flex h-11 w-11 items-center justify-center rounded-2xl border border-[#DDD8CB] bg-white text-[#161A18] shadow-md shadow-black/5 transition-colors hover:border-[#0F6A4B] hover:text-[#0F6A4B] dark:border-[#323A36] dark:bg-[#1E2220] dark:text-[#F2F0EA] dark:hover:border-[#3ECF9B] dark:hover:text-[#3ECF9B] lg:bottom-6 lg:right-6"
      >
        <Calculator className="h-5 w-5" aria-hidden="true" />
      </button>
    );
  }

  if (mode === 'minimized') {
    return (
      <div className="fixed bottom-20 right-4 z-30 flex items-center gap-2 rounded-2xl border border-[#DDD8CB] bg-white py-2 pl-3.5 pr-2 shadow-lg shadow-black/10 dark:border-[#323A36] dark:bg-[#1E2220] lg:bottom-6 lg:right-6">
        <Calculator className="h-4 w-4 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
        <span className="max-w-[120px] truncate font-mono text-sm font-medium tabular-nums text-[#161A18] dark:text-[#F2F0EA]">
          {display}
        </span>
        <button
          type="button"
          onClick={() => setMode('open')}
          aria-label="Restore calculator"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] dark:text-[#9DA6A1] dark:hover:bg-[#2A302D]"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setMode('closed')}
          aria-label="Close calculator"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] dark:text-[#9DA6A1] dark:hover:bg-[#2A302D]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  const keyBase =
    'flex h-11 items-center justify-center rounded-xl text-sm font-medium transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F6A4B] dark:focus-visible:ring-[#3ECF9B]';
  const numKey = `${keyBase} bg-[#F6F4EE] text-[#161A18] hover:bg-[#EAE6DC] active:bg-[#E0DBD0] dark:bg-[#252B28] dark:text-[#F2F0EA] dark:hover:bg-[#2E3531]`;
  const fnKey = `${keyBase} bg-[#ECE8DF] text-[#2F3733] hover:bg-[#E1DCD0] dark:bg-[#2C332F] dark:text-[#D5DBD7] dark:hover:bg-[#353E39]`;
  const opKey = (active: boolean) =>
    `${keyBase} ${
      active
        ? 'bg-[#0F6A4B] text-white dark:bg-[#147D58]'
        : 'bg-[#E5F1EC] text-[#0B543B] hover:bg-[#D5E9E0] dark:bg-[#19352B] dark:text-[#5EE0B0] dark:hover:bg-[#1F4235]'
    }`;

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="region"
      aria-label="Calculator"
      className="kk-enter fixed bottom-20 left-4 z-30 w-[264px] rounded-2xl border border-[#DDD8CB] bg-white p-3.5 shadow-2xl shadow-black/15 focus:outline-none dark:border-[#323A36] dark:bg-[#1D211F] lg:bottom-6 lg:left-auto lg:right-6"
    >
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#3E4742] dark:text-[#C5CCC8]">
          <Calculator className="h-3.5 w-3.5 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
          Calculator
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => void copyResult()}
            aria-label="Copy calculator result"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] dark:text-[#9DA6A1] dark:hover:bg-[#2A302D]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#0F6A4B] dark:text-[#3ECF9B]" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setMode('minimized')}
            aria-label="Minimize calculator"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] dark:text-[#9DA6A1] dark:hover:bg-[#2A302D]"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setMode('closed')}
            aria-label="Close calculator"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5C6660] hover:bg-[#EFECE4] dark:text-[#9DA6A1] dark:hover:bg-[#2A302D]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mb-3 rounded-xl bg-[#F6F4EE] px-3.5 py-3 text-right dark:bg-[#141716]">
        <div className="h-4 truncate font-mono text-[11px] text-[#6B7570] dark:text-[#8B948F]">
          {expression || '\u00A0'}
        </div>
        <output
          data-testid="calculator-display"
          className="mt-0.5 block truncate font-mono text-2xl font-medium tracking-tight tabular-nums text-[#161A18] dark:text-[#F2F0EA]"
        >
          {display}
        </output>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        <button type="button" onClick={clearAll} className={`${fnKey} col-span-2`}>
          Clear
        </button>
        <button type="button" onClick={deleteLast} aria-label="Delete last digit" className={fnKey}>
          <Delete className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => chooseOperator('/')} aria-label="Divide" className={opKey(operator === '/' && waitingNext)}>
          ÷
        </button>

        {['7', '8', '9'].map((d) => (
          <button key={d} type="button" onClick={() => inputDigit(d)} className={numKey}>
            {d}
          </button>
        ))}
        <button type="button" onClick={() => chooseOperator('*')} aria-label="Multiply" className={opKey(operator === '*' && waitingNext)}>
          ×
        </button>

        {['4', '5', '6'].map((d) => (
          <button key={d} type="button" onClick={() => inputDigit(d)} className={numKey}>
            {d}
          </button>
        ))}
        <button type="button" onClick={() => chooseOperator('-')} aria-label="Subtract" className={opKey(operator === '-' && waitingNext)}>
          −
        </button>

        {['1', '2', '3'].map((d) => (
          <button key={d} type="button" onClick={() => inputDigit(d)} className={numKey}>
            {d}
          </button>
        ))}
        <button type="button" onClick={() => chooseOperator('+')} aria-label="Add" className={opKey(operator === '+' && waitingNext)}>
          +
        </button>

        <button type="button" onClick={() => inputDigit('0')} className={`${numKey} col-span-2`}>
          0
        </button>
        <button type="button" onClick={inputDecimal} aria-label="Decimal point" className={numKey}>
          .
        </button>
        <button
          type="button"
          onClick={commitEquals}
          aria-label="Equals"
          className={`${keyBase} bg-[#0F6A4B] text-white hover:bg-[#0B543B] dark:bg-[#127854] dark:hover:bg-[#0F6647]`}
        >
          =
        </button>
      </div>
    </div>
  );
}
