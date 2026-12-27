import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthContext';
import { DataSyncProvider } from './context/DataSyncContext';
import { PortfolioProvider } from './context/PortfolioContext';
import { UiProvider } from './context/UiContext';
import { isDemo } from './lib/demo';

function App() {
  return (
    <ErrorBoundary>
      <UiProvider>
        <AuthProvider enabled={!isDemo}>
          <PortfolioProvider>
            <DataSyncProvider>
              <AppShell />
            </DataSyncProvider>
          </PortfolioProvider>
        </AuthProvider>
      </UiProvider>
    </ErrorBoundary>
  );
}

export default App;
