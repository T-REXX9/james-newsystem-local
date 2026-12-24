import React, { useId } from 'react';

interface DiscountRemarksProps {
  /** One line per discount event, written by the system only. */
  value?: string;
  labelClassName: string;
}

/**
 * Internal record of every discount on an order. Read-only, and never part of a
 * printout or an exported image: keep both attributes on the wrapper.
 */
const DiscountRemarks: React.FC<DiscountRemarksProps> = ({ value = '', labelClassName }) => {
  const id = useId();
  const lineCount = value ? value.split('\n').length : 1;

  return (
    <div data-jpeg-export-ignore className="grid grid-cols-[150px_minmax(0,1fr)] items-start gap-x-3 print:hidden">
      <label htmlFor={id} className={`${labelClassName} pt-[6px]`}>Discount remarks:</label>
      <textarea
        id={id}
        readOnly
        value={value}
        rows={Math.min(8, lineCount + 1)}
        placeholder="No discount recorded"
        className="w-full resize-y rounded-[4px] border border-[#c9c9c9] bg-[#f2f2f2] px-3 py-[7px] text-[13px] leading-5 text-[#333] outline-none focus-visible:border-[#7a9ab5]"
      />
    </div>
  );
};

export default DiscountRemarks;
