const POPULAR_NPM = [
  'react',
  'react-dom',
  'axios',
  'lodash',
  'express',
  'next',
  'vue',
  'svelte',
  'zod',
  'prisma',
  '@prisma/client',
  '@supabase/supabase-js',
  'firebase',
  'typescript',
  'vite',
  'tailwindcss',
  'chart.js',
  'dayjs',
  'moment',
  'uuid',
  'dotenv',
  'openai',
  '@anthropic-ai/sdk',
  'socket.io-client',
  'react-router-dom',
  'zustand',
  'redux',
  '@reduxjs/toolkit',
  'styled-components',
  'framer-motion',
  'three',
  'd3',
  'csv-parse',
  'jsonwebtoken',
  'bcryptjs',
];

const POPULAR_PYPI = [
  'requests',
  'flask',
  'django',
  'numpy',
  'pandas',
  'fastapi',
  'uvicorn',
  'pydantic',
  'boto3',
  'sqlalchemy',
  'pytest',
  'scipy',
  'scikit-learn',
  'openai',
  'anthropic',
  'transformers',
  'torch',
  'httpx',
  'aiohttp',
  'celery',
];

const POPULAR_GO = [
  'github.com/gin-gonic/gin',
  'github.com/labstack/echo',
  'github.com/gofiber/fiber',
  'gorm.io/gorm',
  'github.com/spf13/cobra',
  'go.uber.org/zap',
  'golang.org/x/crypto',
  'golang.org/x/net',
  'github.com/gorilla/mux',
  'github.com/redis/go-redis',
  'github.com/golang-jwt/jwt',
  'github.com/google/uuid',
];

export function levenshtein(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

export function findClosestPopular(
  name: string,
  ecosystem: 'npm' | 'PyPI' | 'Go',
): { name: string; distance: number } | null {
  const candidates = ecosystem === 'npm' ? POPULAR_NPM : ecosystem === 'Go' ? POPULAR_GO : POPULAR_PYPI;
  let best: { name: string; distance: number } | null = null;
  for (const candidate of candidates) {
    if (candidate.toLowerCase() === name.toLowerCase()) return { name: candidate, distance: 0 };
    const distance = levenshtein(name, candidate);
    if (!best || distance < best.distance) best = { name: candidate, distance };
  }
  return best;
}

export function packageAgeDays(createdAt: string | undefined, now = Date.now()): number | undefined {
  if (!createdAt) return undefined;
  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) return undefined;
  return Math.max(0, Math.floor((now - timestamp) / 86_400_000));
}
