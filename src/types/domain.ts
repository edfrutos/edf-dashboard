export type DomainStatus = 'active' | 'inactive' | 'expired' | 'pending';
export type SSLStatus = 'valid' | 'expiring' | 'expired' | 'none';

export interface Domain {
  id: string;
  name: string;
  ip: string;
  status: DomainStatus;
  sslStatus: SSLStatus;
  sslExpiry: string;
  domainExpiry: string;
  diskUsage: number; // MB
  diskQuota: number; // MB
  bandwidth: number; // GB used this month
  createdAt: string;
  lastUpdated: string;
  baseDomainId?: number;
  isSubdomain?: boolean;
  /** type/domain para subdominios; type/site para dominios principales (edefrutos.me, multisitio) */
  pleskOverviewType?: 'domain' | 'site';
}

export interface ServerStats {
  cpuUsage: number;
  /** Indica si el valor proviene de Plesk directo (exact) o de estimación por load average (estimated) */
  cpuUsageNote?: 'exact' | 'estimated';
  ramUsage: number;
  ramTotal: number;
  diskUsage: number;
  diskTotal: number;
  uptime: string;
  hostname: string;
  os: string;
  pleskVersion: string;
}
