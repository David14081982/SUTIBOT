// src/lib/api.js
import axios from 'axios';

const API = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://187.124.231.196:3001/api',
  timeout: 15000,
});

API.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// NUNCA redirigir automáticamente al login desde el interceptor.
// Solo AuthContext decide cuándo cerrar la sesión, después de reintentos.
// El interceptor solo rechaza la promesa para que el llamador maneje el error.
API.interceptors.response.use(
  (res) => res,
  (err) => {
    return Promise.reject(err);
  }
);

export default API;

export const getAccountStateKeywords    = ()          => API.get('/account-state/keywords');
export const updateAccountStateKeywords = (keywords)  => API.put('/account-state/keywords', { keywords });
