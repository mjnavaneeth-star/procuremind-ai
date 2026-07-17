import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Route, Switch, Router as WouterRouter } from 'wouter';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from 'next-themes';
import NotFound from '@/pages/not-found';
import { Layout } from '@/components/layout';
import { PulseProvider } from '@/contexts/pulse-context';
import Dashboard from '@/pages/dashboard';
import ContractIntelligence from '@/pages/contracts';
import ContractReport from '@/pages/contract-report';
import StrategicSourcing from '@/pages/sourcing';
import SpendIntelligence from '@/pages/spend';

const queryClient = new QueryClient();

// Placeholder for other pages to avoid crashing
function Placeholder({ title }: { title: string }) {
  return (
    <div className="flex h-[calc(100vh-10rem)] items-center justify-center p-8 text-center animate-in fade-in zoom-in-95 duration-500">
      <div className="max-w-md space-y-4">
        <div className="w-16 h-16 bg-muted rounded-2xl mx-auto flex items-center justify-center">
          <div className="w-8 h-8 bg-primary/20 rounded-lg animate-pulse" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
        <p className="text-muted-foreground">
          This module is part of the ProcureMind AI platform. The dashboard is currently the primary interface available for review.
        </p>
      </div>
    </div>
  );
}

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/contracts" component={ContractIntelligence} />
        <Route path="/contracts/report" component={ContractReport} />
        <Route path="/sourcing" component={StrategicSourcing} />
        <Route path="/spend" component={SpendIntelligence} />
        <Route path="/copilot" component={() => <Placeholder title="Procurement Copilot (Nova)" />} />
        <Route path="/settings" component={() => <Placeholder title="Platform Settings" />} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <PulseProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
              <Router />
            </WouterRouter>
          </PulseProvider>
          {/* <Toaster /> assumed present in real repo, left commented out to avoid build errors if missing */}
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
