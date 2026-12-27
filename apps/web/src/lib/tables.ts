import { api } from './api';

export const baseQuery = (id: string) => ({
  queryKey: ['base', id],
  queryFn: () => api.getBase(id),
});

export const tableQuery = (id: string) => ({
  queryKey: ['table', id],
  queryFn: () => api.getTable(id),
});
