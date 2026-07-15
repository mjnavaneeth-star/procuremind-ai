import * as React from "react"
import { 
  Card, 
  CardContent, 
  CardHeader, 
  CardTitle 
} from "@/components/ui/card"
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  AreaChart,
  Area
} from "recharts"
import { ArrowUpRight, ArrowDownRight, TrendingUp, AlertTriangle, ShieldCheck, Zap, Search, Briefcase, FileSignature, ChevronRight } from "lucide-react"

const spendData = [
  { month: "Jan", spend: 420 },
  { month: "Feb", spend: 380 },
  { month: "Mar", spend: 550 },
  { month: "Apr", spend: 490 },
  { month: "May", spend: 710 },
  { month: "Jun", spend: 680 },
  { month: "Jul", spend: 820 },
]

const riskData = [
  { category: "IT Services", risk: 28 },
  { category: "Hardware", risk: 15 },
  { category: "Logistics", risk: 42 },
  { category: "Consulting", risk: 19 },
]

export default function Dashboard() {
  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-12 animate-in fade-in duration-700">
      
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Chief Procurement Officer Dashboard</h1>
          <p className="text-muted-foreground text-lg">Executive overview and AI-driven intelligence for Q3 2024.</p>
        </div>
        <div className="flex items-center gap-3">
          <button className="px-4 py-2 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors">
            Download Report
          </button>
          <button className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm">
            Ask Nova Copilot
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="hover:border-primary/30 transition-all hover:shadow-md cursor-default">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Spend (YTD)</CardTitle>
            <TrendingUp className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">$1.24B</div>
            <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1 font-medium">
              <span className="text-destructive flex items-center bg-destructive/10 px-1.5 py-0.5 rounded"><ArrowUpRight className="w-3 h-3 mr-0.5"/> 4.1%</span> vs last year
            </p>
          </CardContent>
        </Card>

        <Card className="hover:border-primary/30 transition-all hover:shadow-md cursor-default">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Active Suppliers</CardTitle>
            <Briefcase className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">2,845</div>
            <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1 font-medium">
              <span className="text-primary flex items-center bg-primary/10 px-1.5 py-0.5 rounded"><ArrowDownRight className="w-3 h-3 mr-0.5"/> 12</span> consolidated
            </p>
          </CardContent>
        </Card>

        <Card className="hover:border-primary/30 transition-all hover:shadow-md cursor-default">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Contracts at Risk</CardTitle>
            <FileSignature className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">14</div>
            <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1 font-medium">
              <span className="text-destructive flex items-center font-semibold">+3</span> require attention
            </p>
          </CardContent>
        </Card>

        <Card className="hover:border-primary/30 transition-all hover:shadow-md cursor-default">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Avg ESG Score</CardTitle>
            <ShieldCheck className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">B+</div>
            <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1 font-medium">
              <span className="text-primary flex items-center"><ArrowUpRight className="w-3 h-3 mr-0.5"/></span> improving trend
            </p>
          </CardContent>
        </Card>

        <Card className="bg-primary/5 border-primary/20 hover:border-primary/40 transition-all hover:shadow-md cursor-default relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-primary/10 rounded-full blur-2xl -mr-10 -mt-10" />
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-primary">Savings Opportunity</CardTitle>
            <Zap className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-primary tracking-tight">$42.5M</div>
            <p className="text-xs text-primary/80 mt-1.5 font-medium">Identified across 8 categories</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Main Charts Area */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">Spend Trajectory vs Forecast</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-[320px] w-full mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={spendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorSpend" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.2}/>
                        <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                    <XAxis 
                      dataKey="month" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12, fontWeight: 500 }} 
                      dy={10}
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12, fontWeight: 500 }} 
                      tickFormatter={(val) => `$${val}M`}
                    />
                    <Tooltip 
                      contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                      itemStyle={{ color: 'hsl(var(--foreground))', fontWeight: 600 }}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="spend" 
                      stroke="hsl(var(--primary))" 
                      strokeWidth={3}
                      fillOpacity={1} 
                      fill="url(#colorSpend)" 
                      activeDot={{ r: 6, fill: "hsl(var(--primary))", stroke: "hsl(var(--background))", strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold">Risk by Category</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[220px] w-full mt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={riskData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                      <XAxis 
                        dataKey="category" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11, fontWeight: 500 }}
                        dy={10} 
                      />
                      <YAxis 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11, fontWeight: 500 }} 
                      />
                      <Tooltip 
                        contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                        cursor={{ fill: 'hsl(var(--muted))' }}
                      />
                      <Bar dataKey="risk" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} barSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold">Compliance Status</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col justify-center h-[240px]">
                <div className="space-y-5">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-muted-foreground">SOC2 Certifications</span>
                      <span className="font-bold">92%</span>
                    </div>
                    <div className="h-2.5 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-primary rounded-full" style={{ width: '92%' }} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-muted-foreground">ISO 27001</span>
                      <span className="font-bold">78%</span>
                    </div>
                    <div className="h-2.5 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-primary/70 rounded-full" style={{ width: '78%' }} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-muted-foreground">Code of Conduct Signed</span>
                      <span className="font-bold">99%</span>
                    </div>
                    <div className="h-2.5 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-primary rounded-full" style={{ width: '99%' }} />
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* AI Insights Sidebar */}
        <div className="lg:col-span-1 space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Zap className="w-4 h-4 text-primary fill-primary/20" />
              Recent AI Insights
            </h2>
            <button className="text-sm text-primary font-medium hover:underline flex items-center">
              View all <ChevronRight className="w-4 h-4 ml-0.5" />
            </button>
          </div>

          <div className="space-y-3">
            
            <Card className="border-primary/30 bg-primary/5 shadow-sm relative overflow-hidden group hover:border-primary/50 transition-colors">
              <div className="absolute top-0 left-0 w-1 h-full bg-primary" />
              <CardContent className="p-4">
                <div className="flex justify-between items-start gap-4 mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-primary">Strategic Action</span>
                  <span className="text-xs text-muted-foreground font-medium">Just now</span>
                </div>
                <h3 className="font-medium mb-3 text-sm leading-relaxed text-foreground">
                  Anomaly detected in IT hardware spend: TechCorp invoices are 15% higher than Q2 baseline.
                </h3>
                <div className="flex gap-2">
                  <button className="text-xs bg-primary text-primary-foreground px-3 py-1.5 rounded-md font-medium hover:bg-primary/90 transition-colors shadow-sm">
                    Investigate
                  </button>
                  <button className="text-xs bg-background border text-foreground px-3 py-1.5 rounded-md font-medium hover:bg-muted transition-colors">
                    Dismiss
                  </button>
                </div>
              </CardContent>
            </Card>

            <Card className="shadow-sm hover:border-primary/20 transition-colors">
              <CardContent className="p-4">
                <div className="flex justify-between items-start gap-4 mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Market Alert</span>
                  <span className="text-xs text-muted-foreground font-medium">2 hrs ago</span>
                </div>
                <h3 className="font-medium mb-2 text-sm leading-relaxed text-foreground">
                  Copper prices forecasted to increase 8% next quarter. Recommend advancing POs for Q4 production.
                </h3>
                <button className="text-xs text-primary font-semibold hover:underline mt-1 flex items-center">
                  Review exposure <ArrowUpRight className="w-3 h-3 ml-1" />
                </button>
              </CardContent>
            </Card>

            <Card className="shadow-sm hover:border-primary/20 transition-colors">
              <CardContent className="p-4">
                <div className="flex justify-between items-start gap-4 mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Contract Insight</span>
                  <span className="text-xs text-muted-foreground font-medium">5 hrs ago</span>
                </div>
                <h3 className="font-medium mb-2 text-sm leading-relaxed text-foreground">
                  LogisticsPro MSA expires in 90 days. Current terms lack SLA penalty clauses standard in 80% of your logistics contracts.
                </h3>
                <button className="text-xs text-primary font-semibold hover:underline mt-1 flex items-center">
                  Draft amendment <ArrowUpRight className="w-3 h-3 ml-1" />
                </button>
              </CardContent>
            </Card>

            <Card className="shadow-none border-dashed bg-transparent hover:bg-muted/50 transition-colors cursor-pointer group">
              <CardContent className="p-4 flex flex-col items-center justify-center text-center text-muted-foreground group-hover:text-foreground transition-colors min-h-[120px]">
                <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center mb-3 group-hover:bg-primary/10 transition-colors">
                  <Search className="w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors" />
                </div>
                <p className="text-sm font-semibold text-foreground">Generate deep dive analysis</p>
                <p className="text-xs mt-1 max-w-[200px]">Ask Nova Copilot to scan for custom patterns</p>
              </CardContent>
            </Card>

          </div>
        </div>

      </div>
    </div>
  )
}
