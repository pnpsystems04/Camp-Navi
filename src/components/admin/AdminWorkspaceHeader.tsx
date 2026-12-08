import type { ReactNode, Ref } from "react";
import type { LucideIcon } from "lucide-react";

export default function AdminWorkspaceHeader({ title, description, icon: Icon, titleId, descriptionId, headingRef, children }: {
  title: string; description?: string; icon: LucideIcon; titleId?: string; descriptionId?: string;
  headingRef?: Ref<HTMLHeadingElement>; children?: ReactNode;
}) {
  return <header className="admin-page-header">
    <svg className="admin-page-header-art" viewBox="0 0 540 128" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true">
      <g stroke="#b2e1ef" strokeOpacity=".24">
        <path d="M30 128 139 74l76 20 85-50 95 17L505 0M140 0l28 54 94 24 61 50M255 0l31 36 94 21 72 71M362 0l31 27 91 13 56 41M540 13l-65 45-68 10-78 60M540 73l-61 45-44 10M83 128l69-34 66 18 79-43 62 9 47 50" />
        <path d="m198 43 29-17 18 18-28 16zm130 9 31-16 24 7-33 18zm106 35 29-16 25 6-28 18zm39-62 27-17 23 7-26 17z" fill="#b2e1ef" fillOpacity=".08" />
      </g>
      <path d="m160 103 65-33 65 13 81-47 57 10 55-30" stroke="#9af3e4" strokeWidth="2" strokeDasharray="6 5" strokeLinecap="round" />
      <circle cx="160" cy="103" r="4" fill="#9af3e4" />
      <circle cx="371" cy="36" r="4" fill="#9af3e4" />
      <circle cx="483" cy="16" r="6" stroke="#9af3e4" strokeWidth="2" />
    </svg>
    <div className="admin-page-heading">
      <span className="admin-page-heading-icon" aria-hidden="true"><Icon size={25} /></span>
      <div className="min-w-0">
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined} id={titleId} className="admin-page-title outline-none">{title}</h1>
        {description && <p id={descriptionId} className="mt-1 text-sm">{description}</p>}
      </div>
    </div>
    {children && <div className="admin-page-header-actions">{children}</div>}
  </header>;
}
