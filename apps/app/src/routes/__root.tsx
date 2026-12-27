import { createRootRouteWithContext, HeadContent, Outlet, Scripts, useRouterState } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import type { ZiteRouterContext } from 'zitejs/start';
import { Toaster } from '@project/components/ui/sonner';
import appCss from '../index.css?url';

const THEME_SCRIPT = `(function(){try{var m=window.matchMedia('(prefers-color-scheme: dark)');var f=function(){var s=localStorage.getItem('vet_theme')||'system';document.documentElement.classList.toggle('dark',s==='dark'||(s==='system'&&m.matches))};f();m.addEventListener('change',f)}catch(e){}})();`;

export const Route = createRootRouteWithContext<ZiteRouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'انبار دارویی دامپزشکی' },
      { name: 'theme-color', content: '#0e7a6b' },
      { name: 'description', content: 'مدیریت انبار دارویی دامپزشکی با رهگیری QR' },
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
      { name: 'apple-mobile-web-app-title', content: 'انبار دارو' },
      { name: 'format-detection', content: 'telephone=no' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }, { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' }],
  }),
  component: Outlet,
  shellComponent: RootDocument,
});

// Standalone server only: the Zite platform manages its own manifest and caching.
const SW_SCRIPT = `if('serviceWorker' in navigator){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}`;
// A1: every CSP violation is kept for the scan diagnostics report (read by /more/scan-diagnostics).
const CSP_SCRIPT = `(function(){window.__vetCsp=[];document.addEventListener('securitypolicyviolation',function(e){try{if(window.__vetCsp.length<30)window.__vetCsp.push({at:new Date().toISOString(),directive:e.effectiveDirective||e.violatedDirective||'',blocked:e.blockedURI||'',sample:String(e.sample||'').slice(0,200)})}catch(_){}})})();`;
const standalone = import.meta.env.VITE_STANDALONE === '1';

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: CSP_SCRIPT }} />
        {standalone && <link rel="manifest" href="/manifest.webmanifest" />}
        {standalone && <script dangerouslySetInnerHTML={{ __html: SW_SCRIPT }} />}
        <HeadContent />
      </head>
      <body>
        <NavigationProgress />
        {children}
        <Toaster position="top-center" dir="rtl" richColors />
        <Scripts />
      </body>
    </html>
  );
}

const PHASE_CLASSES = {
  idle: 'scale-x-0 opacity-0 [transition:none]',
  running: 'scale-x-90 opacity-100 [transition:transform_8s_cubic-bezier(0.1,0.7,0.3,1),opacity_150ms]',
  done: 'scale-x-100 opacity-0 [transition:transform_200ms_ease-out,opacity_300ms_ease-out_200ms]',
} as const;

function NavigationProgress() {
  const navigating = useRouterState({ select: state => state.status === 'pending' });
  const [phase, setPhase] = useState<keyof typeof PHASE_CLASSES>('idle');

  useEffect(() => {
    if (navigating) {
      setPhase(current => (current === 'done' ? 'idle' : current));
      const show = setTimeout(() => setPhase('running'), 150);
      return () => clearTimeout(show);
    }
    setPhase(current => (current === 'running' ? 'done' : 'idle'));
    const hide = setTimeout(() => setPhase('idle'), 500);
    return () => clearTimeout(hide);
  }, [navigating]);

  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 origin-right bg-primary motion-reduce:[transition:none] ${PHASE_CLASSES[phase]}`}
    />
  );
}
