// Open Graph image dinámico para la home (preview al compartir en WhatsApp,
// Facebook, etc.). Next 14 lo genera en build/edge runtime. Tamaño 1200×630.
//
// Usa el LOGO REAL (public/logo-dark.png, dorado sobre fondo oscuro) en vez de
// texto plano: el preview debe verse igual que la marca.
//
// Para overrides por ruta, crea `app/(public)/<ruta>/opengraph-image.tsx`
// con el mismo patrón.

import { ImageResponse } from 'next/og';

export const runtime = 'edge';
export const alt = 'Deyanira Makeup Beauty — Salón de belleza en Cieneguilla, Lima';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  // El logo se incrusta como ArrayBuffer (el edge runtime no sirve /public por URL relativa).
  const logoData = await fetch(new URL('../public/logo-dark.png', import.meta.url)).then(
    (res) => res.arrayBuffer(),
  );

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #100815 0%, #1a0510 50%, #100815 100%)',
          position: 'relative',
        }}
      >
        {/* Gold gradient bar */}
        <div style={{
          position: 'absolute',
          top: 0, left: 0, right: 0,
          height: 6,
          background: 'linear-gradient(90deg, transparent, #d4af37, transparent)',
        }} />
        <div style={{
          position: 'absolute',
          bottom: 0, left: 0, right: 0,
          height: 6,
          background: 'linear-gradient(90deg, transparent, #d4af37, transparent)',
        }} />

        {/* Marca: logo real */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 22,
        }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          {/* @ts-expect-error satori acepta ArrayBuffer como src */}
          <img src={logoData} width={561} height={297} />

          <div style={{
            fontSize: 28,
            color: '#fff',
            fontStyle: 'italic',
            opacity: 0.85,
            marginTop: 6,
            fontFamily: 'serif',
          }}>
            Salón de belleza profesional en Cieneguilla, Lima
          </div>

          <div style={{
            fontSize: 18,
            color: 'rgba(255,255,255,0.55)',
            marginTop: 4,
            display: 'flex',
            gap: 24,
            fontFamily: 'sans-serif',
          }}>
            <span>💄 Maquillaje</span>
            <span>💇 Cabello</span>
            <span>💅 Uñas</span>
            <span>✨ Cejas</span>
          </div>
        </div>

        {/* Footer */}
        <div style={{
          position: 'absolute',
          bottom: 32,
          right: 48,
          fontSize: 18,
          color: 'rgba(255,255,255,0.45)',
          fontFamily: 'sans-serif',
        }}>
          deyaniramakeup.pe
        </div>
      </div>
    ),
    { ...size }
  );
}
