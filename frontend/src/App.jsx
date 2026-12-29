import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import MobilApp from './components/MobilApp.jsx';
import Cockpit from './views/Cockpit.jsx';
import TagesCockpit from './views/TagesCockpit.jsx';
import Eingang from './views/Eingang.jsx';
import AllePendenzen from './views/AllePendenzen.jsx';
import Mandanten from './views/Mandanten.jsx';
import OnboardingUnterlagen from './views/OnboardingUnterlagen.jsx';
import Belege from './views/Belege.jsx';
import Liquiditaet from './views/Liquiditaet.jsx';
import Abstimmung from './views/Abstimmung.jsx';
import ZeitVerrechnung from './views/ZeitVerrechnung.jsx';
import Regeln from './views/Regeln.jsx';
import Archiv from './views/Archiv.jsx';
import Wochenrueckblick from './views/Wochenrueckblick.jsx';
import Team from './views/Team.jsx';
import Einstellungen from './views/Einstellungen.jsx';
import Preise from './views/Preise.jsx';
import Zeitjournal from './views/Zeitjournal.jsx';
import Rapporte from './views/Rapporte.jsx';
import RapportEditor from './views/RapportEditor.jsx';
import Offerten from './views/Offerten.jsx';
import OffertEditor from './views/OffertEditor.jsx';
import ErfassungTag from './views/erfassung/ErfassungTag.jsx';
import ErfassungRegeln from './views/erfassung/ErfassungRegeln.jsx';
import ErfassungTaetigkeiten from './views/erfassung/ErfassungTaetigkeiten.jsx';
import ErfassungExport from './views/erfassung/ErfassungExport.jsx';
import ErfassungEinstellungen from './views/erfassung/ErfassungEinstellungen.jsx';
import ErfassungKostensaetze from './views/erfassung/ErfassungKostensaetze.jsx';
import Mandatscontrolling from './views/erfassung/Mandatscontrolling.jsx';
import KurzeKontakte from './views/erfassung/KurzeKontakte.jsx';
import ControllingDashboard from './views/erfassung/ControllingDashboard.jsx';
import SchnellErfassung from './views/erfassung/SchnellErfassung.jsx';
import { RueckkehrDialog, MandantDialog } from './views/erfassung/ErfassungDialoge.jsx';
import { useIstHandy } from './hooks.js';
import ToastHost from './components/ToastHost.jsx';

// Kleine Fenster der Hintergrund-Erfassung (vom lokalen Dienst geoeffnet): ohne Navigation und
// auch bei schmaler Fensterbreite nicht als Handy-Ansicht.
const DIALOG_PFADE = ['/erfassung/rueckkehr', '/erfassung/schnell', '/erfassung/mandant'];

export default function App() {
  return (
    <>
      <AppInhalt />
      <ToastHost />
    </>
  );
}

function AppInhalt() {
  const istHandy = useIstHandy();
  const { pathname } = useLocation();
  if (DIALOG_PFADE.includes(pathname)) {
    return (
      <Routes>
        <Route path="/erfassung/rueckkehr" element={<RueckkehrDialog />} />
        <Route path="/erfassung/schnell" element={<SchnellErfassung />} />
        <Route path="/erfassung/mandant" element={<MandantDialog />} />
      </Routes>
    );
  }
  if (istHandy) return <MobilApp />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<TagesCockpit />} />
        <Route path="/uebersicht" element={<Cockpit />} />
        <Route path="/planen" element={<Navigate to="/" replace />} />
        <Route path="/start" element={<Navigate to="/" replace />} />
        <Route path="/abstimmung" element={<Navigate to="/abstimmung/mwst" replace />} />
        <Route path="/eingang" element={<Eingang />} />
        <Route path="/pendenzen" element={<AllePendenzen />} />
        <Route path="/mandanten" element={<Mandanten />} />
        <Route path="/onboarding-unterlagen" element={<OnboardingUnterlagen />} />
        <Route path="/regeln" element={<Regeln />} />
        <Route path="/wochenrueckblick" element={<Wochenrueckblick />} />
        <Route path="/archiv" element={<Archiv />} />
        <Route path="/offerten" element={<Offerten />} />
        <Route path="/offerten/:id" element={<OffertEditor />} />
        <Route path="/preise" element={<Preise />} />
        <Route path="/zeit" element={<Zeitjournal />} />
        <Route path="/zeit-verrechnung" element={<ZeitVerrechnung />} />
        <Route path="/rapporte" element={<Rapporte />} />
        <Route path="/rapporte/:id" element={<RapportEditor />} />
        <Route path="/kreditoren" element={<Belege key="kreditor" art="kreditor" />} />
        <Route path="/debitoren" element={<Belege key="debitor" art="debitor" />} />
        <Route path="/liquiditaet" element={<Liquiditaet />} />
        <Route path="/abstimmung/mwst" element={<Abstimmung key="mwst" bereich="mwst" />} />
        <Route path="/abstimmung/ahv" element={<Abstimmung key="ahv" bereich="ahv" />} />
        <Route path="/abstimmung/bvg" element={<Abstimmung key="bvg" bereich="bvg" />} />
        <Route path="/abstimmung/uvg" element={<Abstimmung key="uvg" bereich="uvg" />} />
        <Route path="/abstimmung/ktg" element={<Abstimmung key="ktg" bereich="ktg" />} />
        <Route path="/erfassung/tag" element={<ErfassungTag />} />
        <Route path="/erfassung/regeln" element={<ErfassungRegeln />} />
        <Route path="/erfassung/taetigkeiten" element={<ErfassungTaetigkeiten />} />
        <Route path="/erfassung/kontakte" element={<KurzeKontakte />} />
        <Route path="/erfassung/export" element={<ErfassungExport />} />
        <Route path="/erfassung/einstellungen" element={<ErfassungEinstellungen />} />
        <Route path="/erfassung/kostensaetze" element={<ErfassungKostensaetze />} />
        <Route path="/erfassung/controlling" element={<Mandatscontrolling />} />
        <Route path="/erfassung/dashboard" element={<ControllingDashboard />} />
        <Route path="/team" element={<Team />} />
        <Route path="/einstellungen" element={<Einstellungen />} />
      </Route>
    </Routes>
  );
}
