import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { HomePage } from './pages/HomePage';
import { AnalyzePage } from './pages/AnalyzePage';
import { ResultsPage } from './pages/ResultsPage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { AboutPage } from './pages/AboutPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { QueuePage } from './pages/QueuePage';
import { DentistReviewPage } from './pages/DentistReviewPage';
import { ReferralSlipPage } from './pages/ReferralSlipPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="analyze" element={<AnalyzePage />} />
          <Route path="results/:analysisId" element={<ResultsPage />} />
          <Route path="queue" element={<QueuePage />} />
          <Route path="review/:analysisId" element={<DentistReviewPage />} />
          <Route path="how-it-works" element={<HowItWorksPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        {/* Printable slip renders without the site chrome */}
        <Route path="/slip/:analysisId" element={<ReferralSlipPage />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
