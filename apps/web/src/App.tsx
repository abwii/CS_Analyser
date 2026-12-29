import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { HomePage } from './pages/HomePage'
import AdminPage from './pages/AdminPage'
import { LoginPage } from './pages/LoginPage'
import { NewVetoPage } from './pages/NewVetoPage'
import { VetoPage } from './pages/VetoPage'
import { PlayerProfilePage } from './pages/PlayerProfilePage'
import { ComparisonPage } from './pages/ComparisonPage'
import { JoinTeamPage } from './pages/JoinTeamPage'
import TeamPage from './pages/TeamPage'
import OverlayPage from './pages/OverlayPage'
import ReplayPage from './pages/ReplayPage'
import ReviewPage from './pages/ReviewPage'
import TrainingPage from './pages/TrainingPage'
import TeamsPage from './pages/TeamsPage'
import TeamScoutingPage from './pages/TeamScoutingPage'
import TeamDossierPage from './pages/TeamDossierPage'
import { NotFoundPage } from './pages/NotFoundPage'
import DemoPage from './pages/DemoPage'
import DemosPage from './pages/DemosPage'
import DuelsPage from './pages/DuelsPage'
import GrenadesPage from './pages/GrenadesPage'
import PracticePage from './pages/PracticePage'
import QuizPage from './pages/QuizPage'
import OpeningsPage from './pages/OpeningsPage'
import SeasonsPage from './pages/SeasonsPage'
import StratBookPage from './pages/StratBookPage'
import StratEditorPage from './pages/StratEditorPage'
import StratSheetPage from './pages/StratSheetPage'
import MatchesPage from './pages/MatchesPage'
import MatchPage from './pages/MatchPage'
import { SteamCallbackPage } from './pages/SteamCallbackPage'
import { LegalPage } from './pages/LegalPage'
import { Footer } from './components/Footer'
import { NavBar } from './components/NavBar'
import { TeamLayout } from './components/TeamLayout'

function App() {
  return (
    <BrowserRouter>
      <NavBar />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/demos" element={<DemosPage />} />
        <Route path="/auth/steam/callback" element={<SteamCallbackPage />} />
        <Route path="/veto" element={<NewVetoPage />} />
        <Route path="/veto/:sessionId" element={<VetoPage />} />
        <Route path="/teams" element={<TeamsPage />} />
        <Route path="/join/:token" element={<JoinTeamPage />} />
        <Route element={<TeamLayout />}>
          <Route path="/teams/:teamId" element={<TeamPage />} />
          <Route path="/teams/:teamId/scouting" element={<TeamScoutingPage />} />
          <Route path="/teams/:teamId/dossier/:mapName" element={<TeamDossierPage />} />
          <Route path="/teams/:teamId/training" element={<TrainingPage />} />
          <Route path="/teams/:teamId/training/:practiceId" element={<PracticePage />} />
          <Route path="/teams/:teamId/seasons" element={<SeasonsPage />} />
          <Route path="/teams/:teamId/openings/:mapName" element={<OpeningsPage />} />
          <Route path="/teams/:teamId/duels/:mapName" element={<DuelsPage />} />
          <Route path="/teams/:teamId/grenades/:mapName?" element={<GrenadesPage />} />
          <Route path="/teams/:teamId/quiz/:mapName?" element={<QuizPage />} />
          <Route path="/teams/:teamId/strats" element={<StratBookPage />} />
          <Route path="/teams/:teamId/strats/sheet" element={<StratSheetPage />} />
          <Route path="/teams/:teamId/strats/new" element={<StratEditorPage />} />
          <Route path="/teams/:teamId/strats/:stratId" element={<StratEditorPage />} />
        </Route>
        <Route path="/matches" element={<MatchesPage />} />
        <Route path="/teams/:teamId/matches/:matchId" element={<MatchPage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/demos/:demoId" element={<DemoPage />} />
        <Route path="/demos/:demoId/replay" element={<ReplayPage />} />
        <Route path="/overlay" element={<OverlayPage />} />
        <Route path="/players/:playerId" element={<PlayerProfilePage />} />
        <Route path="/compare/:playerAId/:playerBId" element={<ComparisonPage />} />
        <Route path="/legal" element={<LegalPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <Footer />
    </BrowserRouter>
  )
}

export default App
