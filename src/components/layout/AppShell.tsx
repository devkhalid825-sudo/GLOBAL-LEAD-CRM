import React, { useState, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar.js';
import { Topbar } from './Topbar.js';
import { AiCopilotModal } from '../ai/AiCopilotModal.js';
import { api } from '../../api/client.js';
import { IncomingCall } from '../call/IncomingCall.js';

export const AppShell: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Presence heartbeat: counts online time only while the tab is visible AND the user interacted in the last 5 minutes
  useEffect(() => {
    let lastActivity = Date.now();
    const touch = () => {
      lastActivity = Date.now();
    };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));

    const sendBeat = () => {
      const idle = Date.now() - lastActivity > 5 * 60 * 1000;
      if (document.hidden || idle) return;
      api.post('/users/heartbeat', { seconds: 30, path: window.location.pathname }).catch(() => {});
      api.post('/reports/heartbeat', {}).catch(() => {});
    };
    const onVisible = () => {
      if (!document.hidden) sendBeat();
    };

    sendBeat();
    const interval = setInterval(sendBeat, 30000); // every 30s
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, []);

  return (
    <div className="min-h-screen bg-canvas text-tx font-sans flex flex-col lg:flex-row selection:bg-tx selection:text-canvas">
      {/* Sidebar Navigation */}
      <Sidebar isOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Minimal Sticky Topbar */}
        <Topbar onToggleMenu={() => setMobileMenuOpen(true)} />

        {/* Dynamic Outlet Container */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 md:px-8 py-6 sm:py-8">
          <Outlet />
        </main>
      </div>

      {/* Floating Global AI Sales Copilot */}
      <AiCopilotModal />

      {/* Rings + Accept/Decline for incoming team calls */}
      <IncomingCall />
    </div>
  );
};
