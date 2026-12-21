import { apiClient } from './api';
import { DashboardSummary } from '../types';

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const response = await apiClient.get('/dashboard/summary');
  return response.data.data as DashboardSummary;
}
