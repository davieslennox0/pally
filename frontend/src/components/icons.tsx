/** Inline stroke icons for the redesign (no emoji icons). */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 22): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75,
  strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
});

export const IHome = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M3 10.5L12 3l9 7.5" /><path d="M5 9.5V20h14V9.5" /><path d="M10 20v-5h4v5" /></svg>;
export const ICards = ({ size, ...p }: P) => <svg {...base(size)} {...p}><rect x="6" y="3" width="12" height="16" rx="2.5" /><path d="M3.5 7.5v11A2.5 2.5 0 006 21h9" /></svg>;
export const ITrend = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></svg>;
export const ITrophy = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M8 4h8v5a4 4 0 01-8 0V4z" /><path d="M8 6H5a3 3 0 003 4M16 6h3a3 3 0 01-3 4" /><path d="M12 13v4M8.5 21h7M9.5 17h5" /></svg>;
export const IWallet = ({ size, ...p }: P) => <svg {...base(size)} {...p}><rect x="3" y="6" width="18" height="14" rx="3" /><path d="M3 10h18" /><circle cx="16.5" cy="15" r="1.2" /></svg>;
export const IUser = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></svg>;
export const IX = ({ size, ...p }: P) => <svg {...base(size)} {...p} strokeWidth={2.4}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const ICheck = ({ size, ...p }: P) => <svg {...base(size)} {...p} strokeWidth={2.4}><path d="M4.5 12.5l5 5L19.5 7" /></svg>;
export const ISpark = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" /><path d="M19 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></svg>;
export const IPlus = ({ size, ...p }: P) => <svg {...base(size)} {...p} strokeWidth={2.2}><path d="M12 5v14M5 12h14" /></svg>;
export const IBack = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M15 5l-7 7 7 7" /></svg>;
export const IClock = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;
export const IUsers = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0113 0" /><path d="M16 5.5a3.5 3.5 0 010 6.5M18 14a6 6 0 013.5 6" /></svg>;
export const IFlame = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M12 21c4 0 6.5-2.6 6.5-6.2 0-3.6-2.7-5.6-3.7-9.3-2 1.4-2.9 3.3-2.9 5.2-1.3-.8-2-2.3-2-3.7-2.4 2-4.4 4.8-4.4 7.8C5.5 18.4 8 21 12 21z" /></svg>;
export const ISwords = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" /><path d="M9.5 6.5L13 3h3v3l-3.5 3.5M5 14l-2 2 2 2 2-2" /></svg>;
export const IChevron = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M9 5l7 7-7 7" /></svg>;
export const ILock = ({ size, ...p }: P) => <svg {...base(size)} {...p}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>;
export const IReceipt = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" /><path d="M9 8h6M9 12h6M9 16h3" /></svg>;
export const IBall = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7.5l4 2.9-1.5 4.7h-5L8 10.4z" /><path d="M12 3v4.5M16 10.4l4.4-1.4M14.5 15.1l2.7 3.8M9.5 15.1l-2.7 3.8M8 10.4L3.6 9" /></svg>;
export const ILandmark = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M3 9l9-5 9 5" /><path d="M5 9v9M9.5 9v9M14.5 9v9M19 9v9M3 20h18" /></svg>;
export const ILayers = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></svg>;
export const IBolt = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z" /></svg>;
export const ISearch = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>;
export const ISun = ({ size, ...p }: P) => <svg {...base(size)} {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" /></svg>;
export const IMoon = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" /></svg>;
export const IShare = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5" /><path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" /></svg>;
export const ICopy = ({ size, ...p }: P) => <svg {...base(size)} {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>;
export const IArrowUpRight = ({ size, ...p }: P) => <svg {...base(size)} {...p}><path d="M7 17L17 7M8 7h9v9" /></svg>;
