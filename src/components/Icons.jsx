const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const I = (children) => (props) => <svg {...base} {...props}>{children}</svg>;

export const IconOverview = I(<><path d="M4 19V9" /><path d="M10 19V5" /><path d="M16 19v-7" /><path d="M21 19H3" /></>);
export const IconGames = I(<><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 10h16M4 15h16M10 4v16" /></>);
export const IconOpenings = I(<><path d="M5 4h9a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4V4z" /><path d="M9 8h5" /></>);
export const IconTraining = I(<><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>);
export const IconEngine = I(<><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></>);
export const IconFirst = I(<><path d="M6 5v14" /><path d="M18 6l-8 6 8 6z" /></>);
export const IconPrev = I(<path d="M15 6l-6 6 6 6" />);
export const IconNext = I(<path d="M9 6l6 6-6 6" />);
export const IconLast = I(<><path d="M18 5v14" /><path d="M6 6l8 6-8 6z" /></>);
export const IconFlip = I(<><path d="M7 4v14M4 15l3 3 3-3" /><path d="M17 20V6M14 9l3-3 3 3" /></>);
export const IconBulb = I(<><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" /></>);
export const IconCheck = I(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const IconArrow = I(<><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></>);
export const IconRefresh = I(<><path d="M20 11a8 8 0 0 0-14.5-3.5L4 9" /><path d="M4 4v5h5" /><path d="M4 13a8 8 0 0 0 14.5 3.5L20 15" /><path d="M20 20v-5h-5" /></>);
export const IconSearch = I(<><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>);
export const Logo = ({ size = 30 }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="7" fill="#e0a82e" />
    <path d="M16 6l3 5h-6zM12 13h8l-1 5h-6zM10 20h12v3H10zM9 25h14v2H9z" fill="#14231e" />
  </svg>
);
export const IconPatterns = I(<><path d="M4 7h10M4 12h16M4 17h7" /><circle cx="18" cy="7" r="2" /><circle cx="14" cy="17" r="2" /></>);
export const IconSound = I(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>);
export const IconMute = I(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></>);
