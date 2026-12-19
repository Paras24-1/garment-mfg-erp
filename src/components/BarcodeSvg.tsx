'use client';

import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

export default function BarcodeSvg({
  value,
  height = 44,
  width = 1.6,
  displayValue = true,
}: {
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: 'CODE128',
        width,
        height,
        displayValue,
        fontSize: 11,
        margin: 4,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch {
      // ignore invalid barcode characters
    }
  }, [value, height, width, displayValue]);

  return <svg ref={svgRef} className="max-w-full" />;
}
