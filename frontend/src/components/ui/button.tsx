import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
const variants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-[#254f49] text-white hover:bg-[#163a36]',
        outline: 'border border-[#d6dedb] bg-white hover:bg-[#eff5f2]',
        ghost: 'hover:bg-black/5',
        danger: 'bg-[#a93435] text-white hover:bg-[#842123]',
      },
      size: { default: 'h-11 px-5', sm: 'h-9 px-3', icon: 'size-10' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
export function Button({
  className,
  variant,
  size,
  asChild,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof variants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return <Comp data-slot="button" className={cn(variants({ variant, size, className }))} {...props} />;
}
