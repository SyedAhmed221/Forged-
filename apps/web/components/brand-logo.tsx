import Image from 'next/image';

export function BrandLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`brand-logo ${className}`}>
      <Image
        src="/branding/fq-logo.png"
        alt="Forge Quality"
        width={680}
        height={239}
        sizes="(max-width: 640px) 100px, 200px"
        priority
      />
    </span>
  );
}
