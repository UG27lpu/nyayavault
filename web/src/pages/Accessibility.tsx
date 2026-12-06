import { Card, Chip } from '../components/ui.tsx';
import { PublicShell } from '../components/GovChrome.tsx';
import { WorkspaceHeading } from './WorkspaceHeading.tsx';

export default function Accessibility() {
  return (
    <PublicShell trail={[{ label: 'Product information' }]}>
      <div className="shell secondary-workspace public-workspace information-workspace">
        <WorkspaceHeading section="NyayaVault · Product information" title="Clear about what’s here."
          description="How this demonstration works, what it stores, and where its limits are." />
        <nav className="secondary-document-nav" aria-label="On this page">
          <a href="#accessibility">Accessibility</a><a href="#privacy">Privacy</a>
          <a href="#terms">Demo terms</a><a href="#help">Help</a>
        </nav>
        <div className="stack">
          <section id="accessibility">
            <Card title="Accessibility" sub="A work in progress, not a certification">
              <div className="policy-doc">
                <p>NyayaVault aims to support keyboard navigation, readable text, and layouts that adapt
                  to smaller screens. The public file verifier supports both keyboard file selection and drag and drop.</p>
                <p>This build has not undergone an independent accessibility audit. We do not claim WCAG
                  conformance or certification. Screen-reader behavior, zoom, contrast, and complete
                  keyboard workflows need broader testing with people who use assistive technology.</p>
                <div className="row"><Chip tone="n">Keyboard file selection</Chip><Chip tone="n">Responsive layouts</Chip>
                  <Chip tone="warn">Independent audit pending</Chip></div>
              </div>
            </Card>
          </section>
          <section id="privacy">
            <Card title="Privacy & data" sub="Understand what each surface sends">
              <div className="policy-doc">
                <p>This application is a local demonstration with fictional people, case numbers, and
                  contact details. Do not upload real case files, personal information, or confidential material.</p>
                <ul>
                  <li><strong>Document verifier:</strong> file bytes are hashed in your browser. Only the
                    SHA-256 fingerprint is sent to the verification endpoint. A fingerprint may still be linkable
                    to a known file; it is not an anonymity guarantee.</li>
                  <li><strong>Case updates:</strong> the case reference and verification code are sent to the
                    API. SMS delivery is simulated, and the demo code is shown on screen.</li>
                  <li><strong>Signed-in workspace:</strong> a session token and selected purpose are kept in
                    browser storage. Requests and access decisions may be recorded in the application audit trail.</li>
                  <li><strong>Evidence:</strong> uploaded originals, derived records, and metadata are stored by
                    the configured backend. Ledger anchors contain fingerprints and restricted event metadata,
                    not the original file bytes.</li>
                </ul>
                <p>These implementation notes are not a production privacy policy or a claim of legal compliance.
                  A deployed service needs its own data controller, retention policy, and operational review.</p>
              </div>
            </Card>
          </section>
          <section id="terms">
            <Card title="Demonstration terms" sub="Synthetic records, explicit limitations">
              <div className="policy-doc">
                <p>NyayaVault is an evidence-workflow prototype, not a live public service or an affiliated
                  institutional portal. Demonstration records are not legal evidence, and the application does
                  not provide legal advice. References marked <code>[VERIFY]</code> require source review.</p>
                <p>The default ledger is a single-process simulation with locally held validator keys. It
                  demonstrates hash consistency and event anchoring, not independent consensus or production
                  tamper resistance. Signatures labelled <code>SIMULATED-DSC</code> are not certified digital signatures.</p>
              </div>
            </Card>
          </section>
          <section id="copyright">
            <Card title="Source & licensing">
              <div className="policy-doc"><p>The project source is available under the MIT License. See the
                repository’s <code>LICENSE</code> file for the applicable terms.</p></div>
            </Card>
          </section>
          <section id="hyperlinking">
            <Card title="Links & references">
              <div className="policy-doc"><p>External documentation and legal sources are provided for context.
                A reference does not imply endorsement, integration, or affiliation.</p></div>
            </Card>
          </section>
          <section id="help">
            <Card title="A little help getting started">
              <dl className="kv">
                <dt>Open a workspace</dt><dd>Choose a demonstration account on the <a href="/">sign-in page</a>.
                  Use the existing demo credentials documented in the repository.</dd>
                <dt>Verify a file</dt><dd>Open the <a href="/verify">document verifier</a> and select a local file,
                  or paste a SHA-256 digest. No account is needed.</dd>
                <dt>Check a case</dt><dd>Open <a href="/citizen">case updates</a>, enter a reference,
                  and request a simulated verification code.</dd>
                <dt>Understand a refusal</dt><dd>A policy refusal identifies its rule and reason. In the
                  <a href="/policy"> access policy workspace</a>, permitted users can simulate a request and inspect the evaluation trace.</dd>
              </dl>
            </Card>
          </section>
          <section id="feedback">
            <Card title="Feedback">
              <div className="policy-doc"><p>Report usability issues and accessibility barriers in the project
                repository, including the page, browser, and steps needed to reproduce the issue. Do not
                include personal or confidential case information.</p></div>
            </Card>
          </section>
          <section id="sitemap">
            <Card title="Explore NyayaVault">
              <div className="secondary-site-links">
                <a href="/">Workspace overview <span>Cases, evidence, and documents →</span></a>
                <a href="/search">Search <span>Discover records and connections →</span></a>
                <a href="/compliance">Obligations <span>Deadlines and retention →</span></a>
                <a href="/women-safety">Sensitive cases <span>Protected identity workflows →</span></a>
                <a href="/audit">Audit trail <span>Activity and inclusion proofs →</span></a>
                <a href="/ledger">Ledger <span>Anchors and integrity →</span></a>
                <a href="/policy">Access policy <span>Rules and decision traces →</span></a>
                <a href="/verify">Document verifier <span>Check a fingerprint →</span></a>
                <a href="/citizen">Case updates <span>Review case progress →</span></a>
              </div>
            </Card>
          </section>
        </div>
      </div>
    </PublicShell>
  );
}
