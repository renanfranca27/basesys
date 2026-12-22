export type SistemaPlanoSync = 'nexaerp' | 'tramite';

const EVENT_NAME = 'basesys:planos-atualizados';
const STORAGE_KEY = 'basesys_planos_catalog_sync';
const CHANNEL_NAME = 'basesys_planos_sync';

export interface PlanosSyncEventDetail {
  sistema: SistemaPlanoSync | 'all';
  versao?: number | string;
  ts: number;
}

export function calcularValorAnual(valorMensal: number): number {
  const num = Number(valorMensal);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 12 * 100) / 100;
}

function normalizeSistemaSync(sistema?: string | null): SistemaPlanoSync | 'all' {
  const clean = String(sistema || '').trim().toLowerCase();
  if (clean === 'nexaerp' || clean === 'tramite') return clean;
  return 'all';
}

export function notificarCatalogoPlanosAtualizado(
  sistema?: SistemaPlanoSync | string | null,
  versao?: number | string,
): void {
  if (typeof window === 'undefined') return;
  const detail: PlanosSyncEventDetail = {
    sistema: normalizeSistemaSync(sistema),
    versao: versao ?? Date.now(),
    ts: Date.now(),
  };

  try {
    window.dispatchEvent(new CustomEvent<PlanosSyncEventDetail>(EVENT_NAME, { detail }));
  } catch {
    /* ignore */
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(detail));
  } catch {
    /* ignore */
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(detail);
      ch.close();
    }
  } catch {
    /* ignore */
  }
}

export function subscribeCatalogoPlanosAtualizado(
  onChange: (sistema: SistemaPlanoSync | 'all') => void,
  opts?: { sistema?: SistemaPlanoSync; revalidateOnFocus?: boolean },
): () => void {
  if (typeof window === 'undefined') return () => {};

  const target = opts?.sistema;
  const revalidateOnFocus = opts?.revalidateOnFocus !== false;

  const shouldNotify = (incoming?: string | null) => {
    if (!target) return true;
    const norm = normalizeSistemaSync(incoming);
    return norm === 'all' || norm === target;
  };

  const handleCustomEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<PlanosSyncEventDetail>)?.detail;
    if (shouldNotify(detail?.sistema)) {
      onChange(normalizeSistemaSync(detail?.sistema));
    }
  };

  const handleStorage = (ev: StorageEvent) => {
    if (ev.key !== STORAGE_KEY || !ev.newValue) return;
    try {
      const detail = JSON.parse(ev.newValue) as PlanosSyncEventDetail;
      if (shouldNotify(detail?.sistema)) {
        onChange(normalizeSistemaSync(detail?.sistema));
      }
    } catch {
      onChange('all');
    }
  };

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (ev: MessageEvent) => {
        const detail = ev.data as PlanosSyncEventDetail | undefined;
        if (shouldNotify(detail?.sistema)) {
          onChange(normalizeSistemaSync(detail?.sistema));
        }
      };
    }
  } catch {
    bc = null;
  }

  const handleFocus = () => {
    onChange(target || 'all');
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      onChange(target || 'all');
    }
  };

  window.addEventListener(EVENT_NAME, handleCustomEvent);
  window.addEventListener('storage', handleStorage);
  if (revalidateOnFocus) {
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
  }

  return () => {
    window.removeEventListener(EVENT_NAME, handleCustomEvent);
    window.removeEventListener('storage', handleStorage);
    if (revalidateOnFocus) {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    }
    if (bc) {
      try {
        bc.close();
      } catch {
        /* ignore */
      }
    }
  };
}
