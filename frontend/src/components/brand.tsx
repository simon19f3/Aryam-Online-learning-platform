import { AudioLines } from 'lucide-react';
import { useEffect, useState } from 'react';
import { image } from '@/lib/api';
export function Brand() {
  return (
    <div className="brand">
      <span>
        <AudioLines size={25} />
      </span>
      Aryam
    </div>
  );
}
export function Avatar({ file, name }: { file?: string; name: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true,
      current = '';
    setSrc('');
    if (file)
      void image(file)
        .then((url) => {
          current = url;
          if (active) setSrc(url);
          else URL.revokeObjectURL(url);
        })
        .catch(() => {});
    return () => {
      active = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [file]);
  return src ? (
    <img src={src} alt="" className="size-full object-cover rounded-full" />
  ) : (
    <>{name.slice(0, 1)}</>
  );
}
export function Cover({ file, name }: { file?: string; name: string }) {
  const [src, set] = useState('');
  useEffect(() => {
    let active = true,
      url = '';
    set('');
    if (file)
      image(file)
        .then((v) => {
          url = v;
          if (active) set(v);
          else URL.revokeObjectURL(v);
        })
        .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  if (src) return <img className="cover" src={src} alt="" />;
  const colors = ['#f1b49a', '#e8cf90', '#afc8b7', '#c6bfdc', '#aac8d8', '#efbb72'];
  const index = Math.max(
    0,
    ['Piano', 'Guitar', 'Violin', 'Vocal training', 'Drums', 'Saxophone'].indexOf(name),
  );
  return (
    <svg
      viewBox="0 0 400 140"
      preserveAspectRatio="xMidYMid slice"
      className="cover"
      aria-hidden
      style={{ background: colors[index] }}
    >
      <circle fill="#fff" opacity=".25" cx="80" cy="94" r="100" />
      <g fill="none" stroke="#263e3c" opacity=".5">
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} transform={'translate(0 ' + i * 12 + ')'} d="M-40 94Q70 -10 202 54T440 0" />
        ))}
      </g>
      <g
        transform="translate(273 67) rotate(-19)"
        stroke="#233c39"
        strokeWidth="4"
        fill="#fff7e6"
        strokeLinejoin="round"
      >
        {index === 0 ? (
          <>
            {Array.from({ length: 9 }, (_, i) => (
              <rect key={i} x={-95 + i * 23} y="-84" width="23" height="150" rx="5" />
            ))}
            {[1, 2, 4, 5, 6, 8].map((i) => (
              <rect key={i} x={-102 + i * 23} y="-86" width="14" height="110" rx="3" fill="#233c39" />
            ))}
          </>
        ) : index === 1 || index === 2 ? (
          <g transform="rotate(53)">
            <path d="M-20 -28Q-48 -21 -43 5C-40 25 -66 28 -61 65Q-53 119 0 113Q56 113 60 62C60 33 38 20 43 2Q44 -28 18 -28Z" />
            <circle cy="33" r="20" fill="#233c39" />
            <path d="M-10 -105H10V8H-10Z" fill="#233c39" />
            {[-5, 0, 5].map((x) => (
              <path key={x} d={'M' + x + ' -104V70'} strokeWidth="1.5" stroke="#d79764" />
            ))}
            <path d="M-22 70H22" />
          </g>
        ) : index === 3 ? (
          <>
            <rect x="-32" y="-66" width="64" height="101" rx="32" />
            <path
              d="M-45 -7V5A45 45 0 0 0 45 5V-7M0 50V99M-32 -38H32M-32 -25H32M-32 -12H32"
              fill="none"
            />
          </>
        ) : index === 4 ? (
          <>
            <path d="M-82 -15V57Q0 98 82 57V-15Z" />
            <ellipse cy="-15" rx="82" ry="26" />
            <path
              d="M-50 2L-24 71L0 10L27 71L50 5M-40 -15L34 -110M36 -17L-8 -108"
              fill="none"
              strokeWidth="7"
            />
          </>
        ) : (
          <>
            <path d="M-63 -95L-18 -73V34Q-4 79 17 40L26 -8H77L64 46Q24 132 -42 58L-46 -58L-75 -77Z" />
            <ellipse cx="52" cy="-8" rx="34" ry="12" />
            {[0, 1, 2, 3].map((i) => (
              <circle key={i} cx="-21" cy={-40 + i * 20} r="6" />
            ))}
          </>
        )}
      </g>
      <text x="70" y="93" fontSize="66" fill="#233c39">
        ♫
      </text>
    </svg>
  );
}
