export default function VisitorPrivacyNotice() {
  return (
      <div className="text-sm">
        <span className="inline-flex items-center rounded-md bg-[#eef8f6] px-2 py-0.5 text-[10px] font-bold tracking-[0.5px] text-[#087f78] uppercase dark:bg-teal-950/60 dark:text-teal-300">
          Republic Act No. 10173 · Data Privacy Act
        </span>
        <p className="mt-2 font-black">
          Privacy Notice — Camp-Navi civilian visitor sign-in
        </p>
        <div className="mt-4 space-y-4 text-sm leading-6 text-slate-600 dark:text-slate-300">
          <div>
            <p className="font-black text-slate-900 dark:text-slate-100">
              Personal data collected
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>Front and back images of a valid government-issued ID.</li>
              <li>
                A current selfie photo taken with the device camera. A local
                face-landmark check guides head turns and a blink, and checks
                that one face is visible. No facial-recognition template is
                created.
              </li>
              <li>
                Your full name, stated purpose of visit, and selected camp
                destination.
              </li>
              <li>
                QR/session and visit metadata needed to authenticate and operate
                the one-visit request.
              </li>
              <li>
                Live device location when the visit is activated, for authorized
                navigation and safety operations.
              </li>
            </ul>
            <div className="mt-3 rounded-lg border border-[#b9e0d9] bg-[#e8f6f3] px-3 py-2.5 text-xs leading-5 font-medium text-[#1b4d4a] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
              Live GPS is used strictly for in-camp navigation and safety monitoring, and is purged automatically on checkout.
            </div>
            <p className="mt-2">
              The face scan/check runs in the browser and its temporary camera
              frames are not uploaded as separate records. This civilian access
              form does not request the rank/name, PNP email, unit, address,
              education, examination, learning-activity, ticket, PFT, or BMI
              fields described in the separate SISTIMS training notice.
            </p>
          </div>
          <div>
            <p className="font-black text-slate-900 dark:text-slate-100">
              Purposes and lawful processing
            </p>
            <p className="mt-1">
              Data is used to authenticate and verify identity, process civilian
              admission, connect the visitor to the selected destination,
              provide navigation and safety monitoring, review authorized
              security incidents, and comply with applicable legal or
              public-safety obligations. Processing is limited to declared,
              specified, legitimate, adequate, relevant, and necessary purposes
              under the Data Privacy Act. Depending on the activity, the lawful
              basis may include specific consent, the requested visitor service,
              a legal/public-authority obligation, or a legitimate interest that
              does not override your rights.
            </p>
          </div>
          <div>
            <p className="font-black text-slate-900 dark:text-slate-100">
              Access, disclosure, and safeguards
            </p>
            <p className="mt-1">
              Only authorized PNP/camp personnel and service providers who need
              the information to operate the approved service may access it,
              subject to confidentiality and appropriate safeguards. The data is
              not sold or used for unrelated advertising. No facial-recognition
              or solely automated decision is performed in this flow. Reasonable
              organizational, physical, and technical safeguards are applied to
              protect confidentiality, integrity, and availability.
            </p>
          </div>
          <div>
            <p className="font-black text-slate-900 dark:text-slate-100">
              Retention and disposal
            </p>
            <p className="mt-1">
              Personal data is retained only for the approved operational period
              and for as long as necessary for the stated purposes, legal
              obligations, public-safety records, or the establishment,
              exercise, or defense of legal claims. It is securely deleted,
              destroyed, or anonymized when retention is no longer authorized or
              necessary, subject to applicable law and the PNP retention
              schedule.
            </p>
          </div>
          <div>
            <p className="font-black text-slate-900 dark:text-slate-100">
              Your rights
            </p>
            <p className="mt-1">
              Subject to the Data Privacy Act and applicable exceptions, you may
              exercise the right to be informed, access, correct, object,
              withdraw consent where consent is the lawful basis, request
              erasure or blocking where applicable, obtain data portability,
              seek damages, and file a complaint with the National Privacy
              Commission. Withdrawal does not invalidate processing already
              lawfully completed and may prevent this digital visit from
              continuing.
            </p>
          </div>
          <div>
            <p className="font-black text-slate-900 dark:text-slate-100">
              How to exercise your rights or ask questions
            </p>
            <p className="mt-1">
              Please proceed to the PNPTS Center for Law Enforcement Studies
              (CLES) Building, Camp Crame, Quezon City, or contact the
              Compliance Officer for Privacy, Office of the Chief of Staff, at
              (02) 853-745-00 local 6309 or itpo.ts@pnp.gov.ph. You may also
              consult the{" "}
              <a
                href="https://privacy.gov.ph/data-privacy-act/"
                target="_blank"
                rel="noreferrer"
                className="font-bold text-[#087f78] underline dark:text-teal-300"
              >
                Data Privacy Act of 2012
              </a>
              , its{" "}
              <a
                href="https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/"
                target="_blank"
                rel="noreferrer"
                className="font-bold text-[#087f78] underline dark:text-teal-300"
              >
                Implementing Rules and Regulations
              </a>
              , and{" "}
              <a
                href="https://privacy.gov.ph/wp-content/uploads/2023/11/NPC-Circular-No.-2023-04_Guidelines-on-Consent_07Nov2023.pdf"
                target="_blank"
                rel="noreferrer"
                className="font-bold text-[#087f78] underline dark:text-teal-300"
              >
                NPC Circular No. 2023-04 on Consent
              </a>
              .
            </p>
          </div>
        </div>
      </div>
  );
}

export function VisitorTerms() {
  return (
      <div className="text-sm leading-6 text-slate-600 dark:text-slate-300">
        <p className="font-black text-slate-900 dark:text-slate-100">
          Civilian visitor terms
        </p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>
            Provide accurate, current information and your own valid ID and face
            photo.
          </li>
          <li>
            Use this sign-in only for your requested visit, follow entry and
            security instructions, and do not submit another person’s
            information.
          </li>
          <li>
            Access remains subject to verification and authorization.
            Incomplete, false, or invalid information may prevent entry.
          </li>
          <li>
            The privacy notice informs you about processing; the separate
            consent in the next section records your specific choice for this visit.
          </li>
          <li>
            Your temporary visit record and live GPS trail are automatically
            cleared upon checkout.
          </li>
        </ul>
      </div>
  );
}
