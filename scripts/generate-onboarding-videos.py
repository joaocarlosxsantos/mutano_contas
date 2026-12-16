#!/usr/bin/env python3
"""
Gera os 12 vídeos MP4 de onboarding do assistente Pluggy (6 desktop 1280x720 + 6 mobile 390x844)
em `public/onboarding/`, com narração PT-BR via `edge-tts`, gravação via Playwright e
codificação H.264 + AAC via `ffmpeg` (`imageio-ffmpeg`).

Uso:
    python scripts/generate-onboarding-videos.py
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import edge_tts
import imageio_ffmpeg
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "onboarding"
VOICE = "pt-BR-FranciscaNeural"
RATE = "-4%"

STEPS = [
    {
        "id": "v1",
        "desktop_file": "v1-caminho-pluggy.mp4",
        "mobile_file": "v1-caminho-pluggy-mobile.mp4",
        "title": "Passo 1 de 6 · Escolha o caminho",
        "narration": (
            'No Passo 1, escolha "Meus próprios dados via Pluggy Passport" se você está '
            'conectando seus bancos pela primeira vez. Se já gerou seu Client ID e Client Secret '
            'antes, escolha a segunda opção. Depois, clique em "Próximo passo".'
        ),
        "cues": [
            (0.00, 'No Passo 1, escolha "Meus próprios dados via Pluggy Passport"'),
            (0.32, "se você está conectando seus bancos pela primeira vez."),
            (0.56, "Se já gerou seu Client ID e Client Secret antes, escolha a segunda opção."),
            (0.82, 'Depois, clique em "Próximo passo".'),
        ],
    },
    {
        "id": "v2",
        "desktop_file": "v2-passport-banco.mp4",
        "mobile_file": "v2-passport-banco-mobile.mp4",
        "title": "Passo 2 de 6 · Pluggy Passport",
        "narration": (
            'Clique em "Abrir Pluggy Passport" para abrir passport.pluggy.ai/acesso-api em uma '
            "nova aba, entre na sua conta, escolha seu banco e conclua a autorização oficial no "
            "ambiente do próprio banco. Depois, volte para esta página do Mutano Contas."
        ),
        "cues": [
            (0.00, 'Clique em "Abrir Pluggy Passport" para abrir passport.pluggy.ai/acesso-api.'),
            (0.34, "Entre na sua conta, escolha seu banco"),
            (0.58, "e conclua a autorização oficial no ambiente do próprio banco."),
            (0.82, "Depois, volte para esta página do Mutano Contas."),
        ],
    },
    {
        "id": "v3",
        "desktop_file": "v3-passport-chaves.mp4",
        "mobile_file": "v3-passport-chaves-mobile.mp4",
        "title": "Passo 3 de 6 · Gerar chaves no Passport",
        "narration": (
            "No Pluggy Passport, acesse a área Acesso API, gere suas credenciais, copie o "
            "Client ID e salve o Client Secret em um gerenciador de senhas porque ele só "
            "aparece na hora da geração."
        ),
        "cues": [
            (0.00, "No Pluggy Passport, acesse a área Acesso API"),
            (0.30, "gere suas credenciais e copie o Client ID."),
            (0.58, "Salve o Client Secret em um gerenciador de senhas,"),
            (0.80, "porque ele só aparece na hora da geração."),
        ],
    },
    {
        "id": "v4",
        "desktop_file": "v4-colar-validar.mp4",
        "mobile_file": "v4-colar-validar-mobile.mp4",
        "title": "Passo 4 de 6 · Colar e validar chaves",
        "narration": (
            "Role até o formulário de credenciais nesta página, cole o Client ID e o Client "
            "Secret sem espaços extras ou aspas e clique para salvar e validar."
        ),
        "cues": [
            (0.00, "Role até o formulário de credenciais nesta página,"),
            (0.35, "cole o Client ID e o Client Secret sem espaços extras ou aspas"),
            (0.70, "e clique para salvar e validar."),
        ],
    },
    {
        "id": "v5",
        "desktop_file": "v5-conectar-itemid.mp4",
        "mobile_file": "v5-conectar-itemid-mobile.mp4",
        "title": "Passo 5 de 6 · Conectar conta ou itemId",
        "narration": (
            "O itemId é o código que identifica a conexão do seu banco no Pluggy Passport. "
            "Se você já conectou o banco no Passo 2, copie o itemId lá no Passport, cole no "
            'campo "Ou vincule pelo itemId do Passport / Meu Pluggy" e clique em '
            '"Vincular itemId". Se preferir conectar na hora, clique em "Conectar conta".'
        ),
        "cues": [
            (0.00, "O itemId identifica a conexão do seu banco no Pluggy Passport."),
            (0.28, "Se já conectou no Passo 2, copie o itemId no Passport,"),
            (0.54, 'cole no campo e clique em "Vincular itemId".'),
            (0.80, 'Se preferir conectar na hora, clique em "Conectar conta".'),
        ],
    },
    {
        "id": "v6",
        "desktop_file": "v6-sincronizar.mp4",
        "mobile_file": "v6-sincronizar-mobile.mp4",
        "title": "Passo 6 de 6 · Vincular e sincronizar",
        "narration": (
            'Na conexão criada, abra "Contas vinculadas", selecione a conta correspondente no '
            'Mutano Contas, clique em "Salvar vínculo" e depois clique em "Sincronizar agora" '
            "para conferir o status."
        ),
        "cues": [
            (0.00, 'Na conexão criada, abra "Contas vinculadas",'),
            (0.30, "selecione a conta correspondente no Mutano Contas,"),
            (0.58, 'clique em "Salvar vínculo" e depois em "Sincronizar agora"'),
            (0.82, "para conferir o status."),
        ],
    },
    {
        "id": "v-apple-pay",
        "desktop_file": "v-apple-pay.mp4",
        "mobile_file": "v-apple-pay-mobile.mp4",
        "title": "Automação Apple Pay no iPhone Atalhos",
        "narration": (
            "Para registrar compras do Apple Pay automaticamente, acesse Configurações, "
            "Conexões no Mutano Contas, gere seu token externo mascarado e copie o valor. "
            "Em seguida, abra o app Atalhos no iPhone, toque em Automação, selecione "
            "Transação da Carteira e escolha um ou mais cartões de crédito. "
            "Por fim, vincule ao atalho do Mutano Contas, cole o token e ative Executar imediatamente."
        ),
        "cues": [
            (0.00, "Em Configurações > Conexões, gere e copie seu token externo mascarado."),
            (0.28, "No app Atalhos do iPhone, toque em Automação > + > Transação."),
            (0.54, "Escolha um ou mais cartões de crédito e toque em Seguinte."),
            (0.76, "Vincule ao atalho Mutano Contas, cole o token e ative Executar imediatamente."),
        ],
    },
]


def get_duration(ffmpeg_exe: str, media_path: Path) -> float:
    proc = subprocess.run(
        [ffmpeg_exe, "-i", str(media_path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", proc.stderr)
    if not match:
        raise RuntimeError(f"Não foi possível ler duração de {media_path}:\n{proc.stderr}")
    h, m, s = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return h * 3600 + m * 60 + s


async def synthesize_audio(text: str, out_mp3: Path) -> None:
    communicate = edge_tts.Communicate(text, VOICE, rate=RATE)
    await communicate.save(str(out_mp3))


def build_scene_html(step: dict, is_mobile: bool, duration_s: float) -> str:
    step_id = step["id"]
    cues_json = json.dumps(step["cues"], ensure_ascii=False)
    device_cls = "mobile" if is_mobile else "desktop"

    # Tokens visuais fiéis ao src/app/globals.css do Mutano Contas
    base_css = """
    :root {
      --bg: #F5F3EE;
      --surface: #FFFFFF;
      --surface-2: #EFEDE6;
      --surface-3: #E6E3DA;
      --line: rgba(20, 19, 15, 0.12);
      --line-strong: rgba(20, 19, 15, 0.24);
      --text: #14130F;
      --text-muted: #55524B;
      --acento: #047857;
      --on-acento: #FFFFFF;
      --text-in: #0A7A50;
      --in-soft: rgba(10, 122, 80, 0.12);
      --warn-soft: rgba(245, 158, 11, 0.12);
      --warn-border: rgba(245, 158, 11, 0.35);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%; height: 100%;
      background: var(--bg);
      color: var(--text);
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      overflow: hidden;
      -webkit-font-smoothing: antialiased;
    }
    .viewport {
      width: 100%; height: 100%;
      display: flex; flex-direction: column;
      position: relative;
      background: var(--bg);
    }
    .topbar {
      height: 52px;
      background: var(--surface);
      border-bottom: 1px solid var(--line);
      display: flex; align-items: center; justify-content: space-between;
      padding: 0 20px;
      flex-shrink: 0;
    }
    .mobile .topbar { padding: 0 14px; height: 48px; }
    .brand {
      display: flex; align-items: center; gap: 10px;
      font-weight: 700; font-size: 15px; color: var(--text);
    }
    .brand-dot {
      width: 26px; height: 26px; border-radius: 8px;
      background: var(--acento); color: var(--on-acento);
      display: grid; place-items: center; font-size: 13px; font-weight: 800;
    }
    .crumb {
      font-size: 12px; color: var(--text-muted);
      background: var(--surface-2); padding: 4px 10px; border-radius: 999px;
      border: 1px solid var(--line);
    }
    .scroll-stage {
      flex: 1; overflow-y: auto; padding: 20px 28px 86px;
      scroll-behavior: smooth;
    }
    .mobile .scroll-stage { padding: 12px 12px 92px; }
    .container {
      max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 20px;
      box-shadow: 0 1px 2px rgba(20,19,15,0.05), 0 4px 12px rgba(20,19,15,0.04);
    }
    .mobile .card { padding: 14px; border-radius: 14px; }
    .wizard-box {
      background: var(--surface-2);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 18px;
      display: flex; flex-direction: column; gap: 14px;
    }
    .mobile .wizard-box { padding: 13px; gap: 11px; }
    .wizard-head {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
      flex-wrap: wrap;
    }
    .h3 { font-size: 16px; font-weight: 600; }
    .sub { font-size: 14px; line-height: 1.5; color: var(--text-muted); margin-top: 2px; }
    .sub-xs { font-size: 12px; line-height: 1.45; color: var(--text-muted); margin-top: 2px; }
    .progress-track {
      height: 8px; border-radius: 999px; background: var(--surface-3); overflow: hidden;
    }
    .progress-fill {
      height: 100%; background: var(--acento); border-radius: 999px;
      transition: width 0.5s ease;
    }
    .guidance {
      background: var(--surface); border: 1px solid var(--line);
      border-radius: 12px; padding: 14px; font-size: 14px; line-height: 1.6;
      display: flex; flex-direction: column; gap: 10px;
    }
    .guidance ol {
      padding-left: 20px; display: flex; flex-direction: column; gap: 6px;
    }
    .grid-2 {
      display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
    }
    .mobile .grid-2 { grid-template-columns: 1fr; }
    .choice {
      background: var(--surface);
      border: 1.5px solid var(--line);
      border-radius: 12px;
      padding: 14px;
      text-align: left;
      transition: all 0.25s ease;
    }
    .choice.active {
      border-color: var(--acento);
      box-shadow: 0 0 0 3px rgba(4, 120, 87, 0.16);
      background: #F6FBF9;
    }
    .choice-title { font-size: 14px; font-weight: 600; margin-bottom: 4px; }
    .choice-desc { font-size: 14px; color: var(--text-muted); line-height: 1.5; }
    .notice {
      background: var(--warn-soft); border: 1px solid var(--warn-border);
      border-radius: 10px; padding: 10px 12px; font-size: 12px; line-height: 1.45;
    }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      min-height: 40px; padding: 0 16px; border-radius: 11px;
      font-size: 13px; font-weight: 600; border: 1px solid transparent;
      transition: all 0.2s ease; cursor: default;
    }
    .btn-primary { background: var(--acento); color: var(--on-acento); }
    .btn-primary.pulse { box-shadow: 0 0 0 4px rgba(4,120,87,0.28); transform: scale(1.02); }
    .btn-outline { background: var(--surface); border-color: var(--line-strong); color: var(--text); }
    .btn-outline.pulse { border-color: var(--acento); box-shadow: 0 0 0 3px rgba(4,120,87,0.18); }
    .btn-ghost { background: transparent; color: var(--text-muted); }
    .btn-disabled { opacity: 0.48; }
    .footer-nav {
      display: flex; justify-content: space-between; align-items: center;
      border-top: 1px solid var(--line); padding-top: 12px;
    }
    .field { display: flex; flex-direction: column; gap: 5px; }
    .label { font-size: 12.5px; font-weight: 600; }
    .hint { font-size: 11.5px; color: var(--text-muted); }
    .input {
      min-height: 42px; border-radius: 10px; border: 1.5px solid var(--line-strong);
      background: var(--surface); padding: 0 12px;
      display: flex; align-items: center; justify-content: space-between;
      font-family: Consolas, monospace; font-size: 12.5px; color: var(--text);
      transition: all 0.25s ease;
    }
    .input.focus { border-color: var(--acento); box-shadow: 0 0 0 3px rgba(4,120,87,0.16); }
    .banner-ok {
      display: flex; align-items: center; gap: 10px;
      background: var(--in-soft); border: 1px solid rgba(10,122,80,0.3);
      color: var(--text-in); border-radius: 12px; padding: 12px 14px;
      font-size: 13px; font-weight: 600;
      opacity: 0; transform: translateY(6px); transition: all 0.35s ease;
    }
    .banner-ok.show { opacity: 1; transform: translateY(0); }

    /* Browser tabs / Pluggy Passport styling */
    .browser-bar {
      background: #1E2028; color: #E5E7EB;
      padding: 8px 14px; display: flex; align-items: center; gap: 10px;
      font-size: 12px; flex-shrink: 0;
    }
    .tab {
      padding: 5px 12px; border-radius: 8px; background: rgba(255,255,255,0.08);
      color: #CBD5E1; font-weight: 500; transition: all 0.25s ease;
      white-space: nowrap;
    }
    .tab.active { background: #FFFFFF; color: #111827; font-weight: 600; }
    .url-pill {
      margin-left: auto; background: rgba(255,255,255,0.1);
      padding: 4px 12px; border-radius: 999px; font-family: Consolas, monospace;
      font-size: 11.5px; color: #A7F3D0;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .mobile .url-pill { display: none; }

    .passport-shell {
      background: #F8FAFC; min-height: 100%; padding: 22px; color: #0F172A;
    }
    .mobile .passport-shell { padding: 14px; }
    .passport-card {
      max-width: 780px; margin: 0 auto;
      background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px;
      padding: 20px; box-shadow: 0 4px 18px rgba(15,23,42,0.06);
      display: flex; flex-direction: column; gap: 14px;
    }
    .mobile .passport-card { padding: 14px; }
    .passport-brand {
      display: flex; align-items: center; justify-content: space-between;
      border-bottom: 1px solid #E2E8F0; padding-bottom: 12px;
    }
    .passport-logo {
      display: flex; align-items: center; gap: 8px; font-weight: 800; font-size: 15px; color: #0F172A;
    }
    .passport-badge {
      background: #EEF2FF; color: #3730A3; font-size: 11px; font-weight: 700;
      padding: 4px 10px; border-radius: 999px;
    }
    .bank-grid {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;
    }
    .mobile .bank-grid { grid-template-columns: 1fr; }
    .bank-item {
      border: 1.5px solid #E2E8F0; border-radius: 12px; padding: 12px;
      display: flex; align-items: center; gap: 10px; transition: all 0.25s ease;
    }
    .bank-item.selected {
      border-color: #4F46E5; background: #EEF2FF;
      box-shadow: 0 0 0 3px rgba(79,70,229,0.16);
    }
    .bank-icon {
      width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center;
      color: #fff; font-weight: 800; font-size: 13px; flex-shrink: 0;
    }
    .secret-mask {
      display: inline-flex; align-items: center; gap: 8px;
      background: #0F172A; color: #F8FAFC; padding: 6px 12px; border-radius: 8px;
      font-family: Consolas, monospace; font-size: 12.5px; letter-spacing: 1px;
    }
    .vault-card {
      background: #0F172A; color: #F8FAFC; border-radius: 14px; padding: 16px;
      display: flex; flex-direction: column; gap: 10px;
      border: 1px solid #334155;
      opacity: 0; transform: translateY(8px); transition: all 0.35s ease;
    }
    .vault-card.show { opacity: 1; transform: translateY(0); }

    /* Modal / Sheet */
    .modal-backdrop {
      position: absolute; inset: 0; background: rgba(20, 19, 15, 0.45);
      display: flex; align-items: center; justify-content: center; padding: 16px;
      opacity: 0; pointer-events: none; transition: opacity 0.25s ease;
      z-index: 30;
    }
    .modal-backdrop.show { opacity: 1; }
    .modal-box {
      width: 100%; max-width: 520px; background: var(--surface);
      border-radius: 18px; border: 1px solid var(--line);
      padding: 20px; box-shadow: 0 20px 50px rgba(0,0,0,0.25);
      display: flex; flex-direction: column; gap: 12px;
    }
    .mobile .modal-box { padding: 15px; }

    /* Cursor / Touch highlight */
    .pointer {
      position: fixed; z-index: 90; pointer-events: none;
      transition: left 0.65s cubic-bezier(0.22, 1, 0.36, 1), top 0.65s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
    }
    .cursor-arrow {
      width: 24px; height: 24px;
      filter: drop-shadow(0 2px 4px rgba(0,0,0,0.35));
    }
    .touch-dot {
      width: 34px; height: 34px; border-radius: 999px;
      background: rgba(4, 120, 87, 0.25);
      border: 2.5px solid #047857;
      transform: translate(-50%, -50%);
      box-shadow: 0 2px 10px rgba(4,120,87,0.35);
    }
    .click-ring {
      position: fixed; z-index: 89; pointer-events: none;
      width: 44px; height: 44px; border-radius: 999px;
      border: 3px solid #047857;
      transform: translate(-50%, -50%) scale(0.4);
      opacity: 0;
    }
    .click-ring.pop {
      animation: popRing 0.55s ease-out forwards;
    }
    @keyframes popRing {
      0% { transform: translate(-50%, -50%) scale(0.35); opacity: 0.95; }
      100% { transform: translate(-50%, -50%) scale(1.45); opacity: 0; }
    }

    /* Subtitle bar */
    .subtitle-bar {
      position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%);
      max-width: calc(100% - 28px);
      background: rgba(20, 19, 15, 0.88);
      color: #FFFFFF;
      padding: 8px 16px; border-radius: 12px;
      font-size: 14px; line-height: 1.35; text-align: center;
      box-shadow: 0 6px 20px rgba(0,0,0,0.25);
      z-index: 80;
    }
    .mobile .subtitle-bar {
      font-size: 12.5px; padding: 7px 12px; bottom: 10px; width: calc(100% - 20px);
    }
    """

    # Corpo HTML específico de cada passo
    if step_id == "v1":
        body_html = """
        <div class="topbar">
          <div class="brand"><div class="brand-dot">M</div>Mutano Contas</div>
          <div class="crumb">Configurações · Integração</div>
        </div>
        <div class="scroll-stage" id="stage">
          <div class="container">
            <div class="wizard-box">
              <div class="wizard-head">
                <div>
                  <div class="h3">Assistente de configuração Pluggy</div>
                  <div class="sub">Passo 1 de 6 · Um passo por vez. Suas chaves não ficam salvas neste guia.</div>
                </div>
                <div class="btn btn-outline">Abrir Pluggy Passport ↗</div>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width: 16.6%;"></div></div>
              <div class="h3">1. Escolha como conectar seus bancos</div>
              <div class="guidance">
                <p>Selecione abaixo se você vai começar do zero ou se já tem suas chaves.</p>
                <ol>
                  <li>Escolha uma das duas opções abaixo.</li>
                  <li>Na dúvida, clique em "Meus próprios dados via Pluggy Passport".</li>
                  <li>Clique em "Próximo passo" para continuar.</li>
                </ol>
              </div>
              <div class="grid-2">
                <div class="choice" id="opt-personal">
                  <div class="choice-title">Meus próprios dados via Pluggy Passport</div>
                  <div class="choice-desc">Conecte seus bancos e gere suas chaves no Pluggy Passport.</div>
                </div>
                <div class="choice" id="opt-existing">
                  <div class="choice-title">Já tenho Client ID e Client Secret</div>
                  <div class="choice-desc">Use se você já gerou suas chaves antes.</div>
                </div>
              </div>
              <div class="footer-nav">
                <div class="btn btn-ghost btn-disabled">Voltar</div>
                <div class="btn btn-primary btn-disabled" id="btn-next">Próximo passo</div>
              </div>
            </div>
          </div>
        </div>
        """
        script_js = """
        schedule(0.15, () => moveTo('#opt-existing'));
        schedule(0.38, () => moveTo('#opt-personal'));
        schedule(0.46, () => {
          clickAt('#opt-personal');
          document.getElementById('opt-personal').classList.add('active');
          document.getElementById('btn-next').classList.remove('btn-disabled');
        });
        schedule(0.74, () => moveTo('#btn-next'));
        schedule(0.84, () => {
          clickAt('#btn-next');
          document.getElementById('btn-next').classList.add('pulse');
        });
        """

    elif step_id == "v2":
        body_html = """
        <div class="browser-bar">
          <div class="tab active" id="tab-mutano">Mutano Contas</div>
          <div class="tab" id="tab-passport">Pluggy Passport</div>
          <div class="url-pill" id="url-pill">mutano.app/configuracoes/integracao</div>
        </div>
        <div class="scroll-stage" id="stage" style="padding:0 0 84px;">
          <div id="view-mutano" style="padding:18px;">
            <div class="container">
              <div class="wizard-box">
                <div class="wizard-head">
                  <div>
                    <div class="h3">Assistente de configuração Pluggy</div>
                    <div class="sub">Passo 2 de 6 · Conecte seu banco no Pluggy Passport</div>
                  </div>
                </div>
                <div class="progress-track"><div class="progress-fill" style="width: 33.3%;"></div></div>
                <div class="h3">2. Conecte seu banco no Pluggy Passport</div>
                <div class="guidance">
                  <div><strong>O que fazer:</strong> Entre no Pluggy Passport e conecte pelo menos um banco por lá primeiro.</div>
                  <div><strong>Como fazer:</strong></div>
                  <ol style="padding-left:18px; display:flex; flex-direction:column; gap:4px;">
                    <li>Abra o Pluggy Passport em uma nova aba usando o botão abaixo.</li>
                    <li>Entre na sua conta, escolha seu banco e faça a autorização oficial.</li>
                    <li>Volte para esta página do Mutano Contas.</li>
                  </ol>
                  <div style="margin-top:6px;">
                    <div class="btn btn-primary" id="btn-open-passport">Abrir Pluggy Passport ↗</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div id="view-passport" class="passport-shell" style="display:none;">
            <div class="passport-card">
              <div class="passport-brand">
                <div class="passport-logo">
                  <div style="width:28px;height:28px;border-radius:8px;background:#4F46E5;color:#fff;display:grid;place-items:center;font-size:14px;">P</div>
                  Pluggy Passport
                </div>
                <span class="passport-badge">Ambiente oficial · Dados fictícios</span>
              </div>
              <div>
                <div style="font-size:15px;font-weight:700;">Escolha seu banco para conectar</div>
                <div style="font-size:12px;color:#64748B;margin-top:2px;">A autorização ocorre diretamente no ambiente seguro do banco escolhido.</div>
              </div>
              <div class="bank-grid">
                <div class="bank-item" id="bank-1">
                  <div class="bank-icon" style="background:#7C3AED;">BD</div>
                  <div><div style="font-size:13px;font-weight:700;">Banco Demo</div><div style="font-size:11px;color:#64748B;">Conta & Cartão</div></div>
                </div>
                <div class="bank-item" id="bank-2">
                  <div class="bank-icon" style="background:#0EA5E9;">CD</div>
                  <div><div style="font-size:13px;font-weight:700;">Cooperativa Sul</div><div style="font-size:11px;color:#64748B;">Open Finance</div></div>
                </div>
                <div class="bank-item" id="bank-3">
                  <div class="bank-icon" style="background:#EA580C;">IB</div>
                  <div><div style="font-size:13px;font-weight:700;">Banco Exemplo</div><div style="font-size:11px;color:#64748B;">Conta Corrente</div></div>
                </div>
              </div>
              <div class="banner-ok" id="passport-auth-ok">
                ✓ Autorização oficial concluída com sucesso · Conexão ativa no Pluggy Passport
              </div>
            </div>
          </div>
        </div>
        """
        script_js = """
        schedule(0.12, () => moveTo('#btn-open-passport'));
        schedule(0.22, () => {
          clickAt('#btn-open-passport');
          document.getElementById('btn-open-passport').classList.add('pulse');
        });
        schedule(0.32, () => {
          document.getElementById('view-mutano').style.display = 'none';
          document.getElementById('view-passport').style.display = 'block';
          document.getElementById('tab-mutano').classList.remove('active');
          document.getElementById('tab-passport').classList.add('active');
          document.getElementById('url-pill').textContent = 'passport.pluggy.ai/acesso-api';
        });
        schedule(0.45, () => moveTo('#bank-1'));
        schedule(0.55, () => {
          clickAt('#bank-1');
          document.getElementById('bank-1').classList.add('selected');
        });
        schedule(0.68, () => {
          document.getElementById('passport-auth-ok').classList.add('show');
        });
        schedule(0.84, () => moveTo('#tab-mutano'));
        schedule(0.90, () => {
          clickAt('#tab-mutano');
          document.getElementById('view-passport').style.display = 'none';
          document.getElementById('view-mutano').style.display = 'block';
          document.getElementById('tab-passport').classList.remove('active');
          document.getElementById('tab-mutano').classList.add('active');
          document.getElementById('url-pill').textContent = 'mutano.app/configuracoes/integracao';
        });
        """

    elif step_id == "v3":
        body_html = """
        <div class="browser-bar">
          <div class="tab active">Pluggy Passport · Acesso API</div>
          <div class="url-pill">passport.pluggy.ai/acesso-api</div>
        </div>
        <div class="scroll-stage" id="stage" style="padding:0 0 84px;">
          <div class="passport-shell">
            <div class="passport-card">
              <div class="passport-brand">
                <div class="passport-logo">
                  <div style="width:28px;height:28px;border-radius:8px;background:#4F46E5;color:#fff;display:grid;place-items:center;font-size:14px;">P</div>
                  Pluggy Passport · Acesso API
                </div>
                <span class="passport-badge">Exemplo ilustrativo</span>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                <div>
                  <div style="font-size:15px;font-weight:700;">Suas credenciais de API</div>
                  <div style="font-size:12px;color:#64748B;">Gere um par de chaves para conectar ao Mutano Contas.</div>
                </div>
                <div class="btn btn-primary" id="btn-gen-keys" style="background:#4F46E5;">Gerar credenciais</div>
              </div>

              <div id="keys-panel" style="display:none; flex-direction:column; gap:12px; border-top:1px solid #E2E8F0; padding-top:14px;">
                <div class="field">
                  <div class="label">Client ID (identificador)</div>
                  <div class="input" id="cid-box">
                    <span>11111111-2222-4333-8444-555555555555</span>
                    <span class="btn btn-outline" id="btn-copy-cid" style="min-height:30px;padding:0 10px;font-size:11.5px;">Copiar</span>
                  </div>
                </div>
                <div class="field">
                  <div class="label">Client Secret (protegido)</div>
                  <div class="input" style="background:#F8FAFC;">
                    <span class="secret-mask">••••••••••••••••••••••••••••</span>
                    <span style="font-size:11px;color:#B45309;font-weight:700;">TARJA DE SEGURANÇA</span>
                  </div>
                  <div class="hint" style="color:#B45309;">O Client Secret só aparece na hora da geração. Salve em um gerenciador de senhas.</div>
                </div>
              </div>

              <div class="vault-card" id="vault-card">
                <div style="display:flex;align-items:center;justify-content:space-between;">
                  <strong style="font-size:13px;">🔐 Gerenciador de Senhas · Mutano / Pluggy</strong>
                  <span style="font-size:11px;color:#34D399;font-weight:600;">Salvo com segurança</span>
                </div>
                <div style="font-size:12px;color:#CBD5E1;font-family:Consolas,monospace;">
                  Client ID: 11111111-2222-4333-8444-555555555555<br/>
                  Client Secret: ••••••••••••••••••••••••••••
                </div>
              </div>
            </div>
          </div>
        </div>
        """
        script_js = """
        schedule(0.14, () => moveTo('#btn-gen-keys'));
        schedule(0.26, () => {
          clickAt('#btn-gen-keys');
          document.getElementById('keys-panel').style.display = 'flex';
        });
        schedule(0.45, () => moveTo('#btn-copy-cid'));
        schedule(0.55, () => {
          clickAt('#btn-copy-cid');
          document.getElementById('btn-copy-cid').textContent = 'Copiado ✓';
          document.getElementById('cid-box').classList.add('focus');
        });
        schedule(0.72, () => {
          document.getElementById('vault-card').classList.add('show');
          scrollToBottom();
        });
        """

    elif step_id == "v4":
        body_html = """
        <div class="topbar">
          <div class="brand"><div class="brand-dot">M</div>Mutano Contas</div>
          <div class="crumb">Configurações · Integração</div>
        </div>
        <div class="scroll-stage" id="stage">
          <div class="container">
            <div class="card" style="display:flex;flex-direction:column;gap:14px;">
              <div>
                <div class="h3">Configurar Pluggy Open Finance</div>
                <div class="sub-xs">Confira com a Pluggy se a modalidade da aplicação permite o uso pretendido.</div>
              </div>
              <div class="guidance" style="background:var(--surface-2);">
                <div class="h3">4. Cole e valide as chaves aqui</div>
                <p>Preencha o formulário desta página com as chaves que você copiou.</p>
                <ol>
                  <li>Role até os campos Client ID e Client Secret nesta página.</li>
                  <li>Cole os dois códigos sem espaços extras.</li>
                  <li>Clique para salvar e validar a conexão.</li>
                </ol>
              </div>
              <div class="field">
                <div class="label">Client ID</div>
                <div class="hint">Identificador único da sua aplicação Pluggy</div>
                <div class="input" id="inp-cid"><span id="txt-cid" style="color:var(--text-muted)">Ex.: 00000000-0000-0000-0000-000000000000</span></div>
              </div>
              <div class="field">
                <div class="label">Client Secret</div>
                <div class="hint">Chave secreta da sua aplicação (criptografada no servidor)</div>
                <div class="input" id="inp-sec"><span id="txt-sec" style="color:var(--text-muted)">Ex.: 00000000-0000-0000-0000-000000000000</span></div>
              </div>
              <div style="font-size:11.5px;color:var(--text-muted);">
                🔒 Criptografia AES-256-GCM com chave de ambiente. O Client Secret é validado na Pluggy e nunca é devolvido ao navegador nem exposto em logs.
              </div>
              <div>
                <div class="btn btn-primary" id="btn-save-creds">Salvar e validar credenciais</div>
              </div>
              <div class="banner-ok" id="creds-ok">
                ✓ Credenciais da Pluggy salvas e validadas com sucesso!
              </div>
            </div>
          </div>
        </div>
        """
        script_js = """
        schedule(0.15, () => moveTo('#inp-cid'));
        schedule(0.28, () => {
          clickAt('#inp-cid');
          document.getElementById('inp-cid').classList.add('focus');
          const el = document.getElementById('txt-cid');
          el.style.color = 'var(--text)';
          el.textContent = '11111111-2222-4333-8444-555555555555';
        });
        schedule(0.48, () => moveTo('#inp-sec'));
        schedule(0.56, () => {
          clickAt('#inp-sec');
          document.getElementById('inp-cid').classList.remove('focus');
          document.getElementById('inp-sec').classList.add('focus');
          const el = document.getElementById('txt-sec');
          el.style.color = 'var(--text)';
          el.textContent = '••••••••••••••••••••••••••••••••••••';
        });
        schedule(0.74, () => moveTo('#btn-save-creds'));
        schedule(0.82, () => {
          clickAt('#btn-save-creds');
          document.getElementById('inp-sec').classList.remove('focus');
          document.getElementById('btn-save-creds').classList.add('pulse');
          document.getElementById('creds-ok').classList.add('show');
          scrollToBottom();
        });
        """

    elif step_id == "v5":
        body_html = """
        <div class="topbar">
          <div class="brand"><div class="brand-dot">M</div>Mutano Contas</div>
          <div class="crumb">Configurações · Integração</div>
        </div>
        <div class="scroll-stage" id="stage">
          <div class="container">
            <div class="card" style="display:flex;flex-direction:column;gap:16px;text-align:center;">
              <div style="margin:0 auto;width:48px;height:48px;border-radius:12px;background:var(--surface-2);border:1px solid var(--line);display:grid;place-items:center;font-size:20px;">💳</div>
              <div>
                <div class="h3">Conectar ao Open Finance</div>
                <div class="sub-xs">Suas credenciais estão configuradas. Conecte sua primeira conta ou cartão diretamente pelo Pluggy Connect.</div>
              </div>
              <div>
                <div class="btn btn-primary" id="btn-connect-acc">+ Conectar conta</div>
              </div>
              <div style="border-top:1px solid var(--line);padding-top:16px;text-align:left;display:flex;flex-direction:column;gap:8px;">
                <div style="font-size:14px;font-weight:500;color:var(--text);">Ou vincule pelo itemId do Passport / Meu Pluggy</div>
                <div class="sub-xs">Cole o itemId copiado no painel do Pluggy (passport.pluggy.ai ou Dashboard Demo). Ele vincula a conexão à sua conta sem abrir o widget.</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <div class="input" id="inp-itemid" style="flex:1;min-width:200px;"><span id="txt-itemid" style="color:var(--text-muted)">Cole o itemId aqui</span></div>
                  <div class="btn btn-outline" id="btn-link-item">Vincular itemId</div>
                </div>
              </div>
              <div class="banner-ok" id="conn-ok">
                ✓ Conexão autorizada. Sincronize agora e confira o resultado por conta para confirmar a leitura dos dados.
              </div>
            </div>
          </div>
        </div>
        <div class="modal-backdrop" id="widget-modal">
          <div class="modal-box">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>Pluggy Connect · Janela de autorização</strong>
              <span style="font-size:12px;color:var(--text-muted);">Exemplo</span>
            </div>
            <div style="background:var(--surface-2);border-radius:12px;padding:14px;font-size:12.5px;line-height:1.5;">
              Aqui você escolhe o banco na hora e autoriza o acesso no app oficial, sem precisar copiar o itemId.
            </div>
          </div>
        </div>
        """
        script_js = """
        schedule(0.14, () => moveTo('#inp-itemid'));
        schedule(0.32, () => {
          clickAt('#inp-itemid');
          document.getElementById('inp-itemid').classList.add('focus');
          const el = document.getElementById('txt-itemid');
          el.style.color = 'var(--text)';
          el.textContent = 'item_demo_9f8a7b6c5d4e';
        });
        schedule(0.50, () => moveTo('#btn-link-item'));
        schedule(0.58, () => {
          clickAt('#btn-link-item');
          document.getElementById('btn-link-item').classList.add('pulse');
          document.getElementById('conn-ok').classList.add('show');
        });
        schedule(0.76, () => moveTo('#btn-connect-acc'));
        schedule(0.84, () => {
          clickAt('#btn-connect-acc');
          document.getElementById('widget-modal').classList.add('show');
        });
        """

    elif step_id == "v-apple-pay":
        body_html = """
        <div class="topbar">
          <div class="brand"><div class="brand-dot">M</div>Mutano Contas</div>
          <div class="crumb" id="ap-crumb">Configurações · Conexões</div>
        </div>
        <div class="scroll-stage" id="stage">
          <div class="container">
            <div id="ap-phase-1" style="display:flex;flex-direction:column;gap:12px;">
              <div class="card" style="display:flex;flex-direction:column;gap:10px;">
                <div class="h3">MCP · Consulta externa</div>
                <div class="sub">Gere um token Bearer para autenticar o atalho do iPhone com segurança.</div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <div class="input" style="flex:1;min-width:210px;" id="ap-token-box">
                    <span id="ap-token-txt" style="color:var(--text-muted);">Nenhum token exibido</span>
                  </div>
                  <div class="btn btn-outline" id="btn-gen-token">Gerar token</div>
                  <div class="btn btn-primary" id="btn-copy-token">Copiar</div>
                </div>
                <div class="banner-ok" id="ap-token-ok">✓ Token mascarado copiado (mutano_v1_••••••••)</div>
              </div>

              <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                <div>
                  <div class="h3">Apple Pay · Atalho no iPhone</div>
                  <div class="sub">Instale o atalho pronto e crie a automação de Transação.</div>
                </div>
                <div class="btn btn-primary" id="btn-open-atalhos">Adicionar Atalho no iPhone</div>
              </div>
            </div>

            <div id="ap-phase-2" style="display:none;flex-direction:column;gap:12px;">
              <div class="card" style="border-color:#CBD5E1;display:flex;flex-direction:column;gap:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line);padding-bottom:10px;">
                  <div>
                    <div class="h3">Atalhos · Nova Automação</div>
                    <div class="sub" id="atalho-step-sub">1. Escolha o gatilho da Carteira / Apple Pay</div>
                  </div>
                  <span class="crumb">iPhone</span>
                </div>

                <div id="atalho-gatilho" style="display:flex;flex-direction:column;gap:8px;">
                  <div class="choice active" id="row-transacao">
                    <div class="choice-title">💳 Transação (Carteira / Apple Pay)</div>
                    <div class="choice-desc">Dispara ao aproximar o iPhone na maquininha</div>
                  </div>
                </div>

                <div id="atalho-cartoes" style="display:none;flex-direction:column;gap:10px;">
                  <div class="grid-2">
                    <div class="choice" id="card-itau">
                      <div class="choice-title">Itaú ·••• 4321</div>
                      <div class="choice-desc">Cartão de crédito</div>
                    </div>
                    <div class="choice" id="card-nubank">
                      <div class="choice-title">Nubank ·••• 8812</div>
                      <div class="choice-desc">Cartão de crédito</div>
                    </div>
                  </div>
                  <div class="choice" id="row-exec-now" style="display:flex;justify-content:space-between;align-items:center;">
                    <div>
                      <div class="choice-title">Executar imediatamente</div>
                      <div class="choice-desc">Envia sem pedir confirmação na tela</div>
                    </div>
                    <span class="crumb" id="exec-badge" style="font-weight:700;">Desativado</span>
                  </div>
                  <div style="display:flex;justify-content:flex-end;">
                    <div class="btn btn-primary" id="btn-atalho-next">Seguinte</div>
                  </div>
                </div>

                <div id="atalho-acao" style="display:none;flex-direction:column;gap:10px;">
                  <div class="field">
                    <div class="label">Atalho vinculado: Mutano Contas · Apple Pay</div>
                    <div class="input" id="ap-bearer-box">
                      <span id="ap-bearer-txt" style="color:var(--text-muted);">Cole o token Bearer aqui...</span>
                    </div>
                    <div class="hint">O token fica protegido e mascarado na gravação.</div>
                  </div>
                  <div style="display:flex;justify-content:flex-end;">
                    <div class="btn btn-primary" id="btn-atalho-done">Concluir</div>
                  </div>
                </div>

                <div class="banner-ok" id="ap-final-ok">
                  ✓ Automação Apple Pay ativa · Executar imediatamente
                </div>
              </div>
            </div>
          </div>
        </div>
        """
        script_js = """
        schedule(0.06, () => moveTo('#btn-gen-token'));
        schedule(0.13, () => {
          clickAt('#btn-gen-token');
          document.getElementById('ap-token-box').classList.add('focus');
          const el = document.getElementById('ap-token-txt');
          el.style.color = 'var(--text)';
          el.textContent = 'mutano_v1_••••••••';
        });
        schedule(0.19, () => moveTo('#btn-copy-token'));
        schedule(0.24, () => {
          clickAt('#btn-copy-token');
          document.getElementById('ap-token-ok').classList.add('show');
        });
        schedule(0.30, () => {
          document.getElementById('ap-phase-1').style.display = 'none';
          document.getElementById('ap-phase-2').style.display = 'flex';
          document.getElementById('ap-crumb').textContent = 'iPhone · App Atalhos';
          moveTo('#row-transacao');
        });
        schedule(0.38, () => {
          clickAt('#row-transacao');
          document.getElementById('atalho-gatilho').style.display = 'none';
          document.getElementById('atalho-cartoes').style.display = 'flex';
          document.getElementById('atalho-step-sub').textContent = '2. Selecione um ou mais cartões e Executar imediatamente';
        });
        schedule(0.47, () => moveTo('#card-itau'));
        schedule(0.52, () => {
          clickAt('#card-itau');
          document.getElementById('card-itau').classList.add('active');
        });
        schedule(0.57, () => moveTo('#card-nubank'));
        schedule(0.61, () => {
          clickAt('#card-nubank');
          document.getElementById('card-nubank').classList.add('active');
        });
        schedule(0.66, () => moveTo('#row-exec-now'));
        schedule(0.70, () => {
          clickAt('#row-exec-now');
          document.getElementById('row-exec-now').classList.add('active');
          const b = document.getElementById('exec-badge');
          b.textContent = 'Ativo ✓';
          b.style.background = 'var(--in-soft)';
          b.style.color = 'var(--text-in)';
        });
        schedule(0.75, () => {
          moveTo('#btn-atalho-next');
          clickAt('#btn-atalho-next');
          document.getElementById('atalho-cartoes').style.display = 'none';
          document.getElementById('atalho-acao').style.display = 'flex';
          document.getElementById('atalho-step-sub').textContent = '3. Vincule o atalho e cole o token Bearer';
        });
        schedule(0.82, () => {
          moveTo('#ap-bearer-box');
          clickAt('#ap-bearer-box');
          document.getElementById('ap-bearer-box').classList.add('focus');
          const el = document.getElementById('ap-bearer-txt');
          el.style.color = 'var(--text)';
          el.textContent = 'mutano_v1_••••••••';
        });
        schedule(0.90, () => moveTo('#btn-atalho-done'));
        schedule(0.94, () => {
          clickAt('#btn-atalho-done');
          document.getElementById('btn-atalho-done').classList.add('pulse');
          document.getElementById('ap-final-ok').classList.add('show');
        });
        """

    else:  # v6
        body_html = """
        <div class="topbar">
          <div class="brand"><div class="brand-dot">M</div>Mutano Contas</div>
          <div class="crumb">Configurações · Integração</div>
        </div>
        <div class="scroll-stage" id="stage">
          <div class="container">
            <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
              <div>
                <div style="display:flex;align-items:center;gap:8px;">
                  <span style="width:10px;height:10px;border-radius:999px;background:var(--text-in);display:inline-block;"></span>
                  <span class="h3">Banco Demo</span>
                  <span class="crumb" id="status-pill">Conectado</span>
                </div>
                <div class="sub-xs" id="sync-sub">Pronto para vincular contas e sincronizar</div>
              </div>
              <div class="btn btn-primary" id="btn-sync-now">↻ Sincronizar agora</div>
            </div>

            <div class="card" style="padding:0;overflow:hidden;">
              <div id="row-linked" style="display:flex;justify-content:space-between;align-items:center;padding:16px;border-bottom:1px solid var(--line);transition:background 0.2s;">
                <div>
                  <div style="font-size:14px;font-weight:500;">Contas vinculadas</div>
                  <div class="sub-xs" id="linked-count">Nenhuma conta local associada à Pluggy</div>
                </div>
                <span style="font-size:16px;color:var(--text-muted);">›</span>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding:16px;">
                <div>
                  <div style="font-size:14px;font-weight:500;">Histórico e faturas</div>
                  <div class="sub-xs">Detalhes e contadores da última leitura</div>
                </div>
                <span style="font-size:16px;color:var(--text-muted);">›</span>
              </div>
            </div>

            <div class="banner-ok" id="sync-ok">
              ✓ Sincronização concluída · Conta Corrente Demo e Cartão Demo atualizados
            </div>
          </div>
        </div>

        <div class="modal-backdrop" id="accounts-modal">
          <div class="modal-box">
            <div class="h3">Contas vinculadas</div>
            <div class="sub-xs">Associe as contas descobertas na Pluggy às suas contas locais cadastradas.</div>
            <div style="background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;">
              <div style="font-size:14px;font-weight:500;">Conta Principal · Conta Bancária</div>
              <div class="input" id="select-acc">
                <span id="select-acc-txt">Selecione uma conta bancária</span>
                <span>▾</span>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <div class="btn btn-primary" id="btn-save-link">Salvar vínculo</div>
            </div>
          </div>
        </div>
        """
        script_js = """
        schedule(0.12, () => moveTo('#row-linked'));
        schedule(0.22, () => {
          clickAt('#row-linked');
          document.getElementById('accounts-modal').classList.add('show');
        });
        schedule(0.36, () => moveTo('#select-acc'));
        schedule(0.44, () => {
          clickAt('#select-acc');
          document.getElementById('select-acc').classList.add('focus');
          document.getElementById('select-acc-txt').textContent = 'Conta Corrente Demo (Pluggy)';
        });
        schedule(0.56, () => moveTo('#btn-save-link'));
        schedule(0.64, () => {
          clickAt('#btn-save-link');
          document.getElementById('accounts-modal').classList.remove('show');
          document.getElementById('linked-count').textContent = '1 conta(s) em sincronização automática';
        });
        schedule(0.75, () => moveTo('#btn-sync-now'));
        schedule(0.84, () => {
          clickAt('#btn-sync-now');
          document.getElementById('btn-sync-now').classList.add('pulse');
          document.getElementById('status-pill').textContent = 'UPDATED';
          document.getElementById('sync-sub').textContent = 'Última sincronização: agora mesmo';
          document.getElementById('sync-ok').classList.add('show');
        });
        """

    pointer_html = (
        '<div class="pointer" id="pointer" style="left:50%;top:50%;"><div class="touch-dot"></div></div>'
        if is_mobile
        else '<div class="pointer" id="pointer" style="left:50%;top:50%;">'
        '<svg class="cursor-arrow" viewBox="0 0 24 24" fill="none">'
        '<path d="M4 3L19 12L11.5 14L8.5 21L4 3Z" fill="#14130F" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/>'
        "</svg></div>"
    )

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>{base_css}</style>
</head>
<body>
  <div class="viewport {device_cls}">
    {body_html}
    {pointer_html}
    <div class="click-ring" id="ring"></div>
    <div class="subtitle-bar" id="subtitle"></div>
  </div>
  <script>
    const DURATION = {duration_s:.3f};
    const CUES = {cues_json};
    const pointer = document.getElementById('pointer');
    const ring = document.getElementById('ring');
    const subtitle = document.getElementById('subtitle');
    const stage = document.getElementById('stage');

    function getCenter(sel) {{
      const el = document.querySelector(sel);
      if (!el) return {{ x: window.innerWidth / 2, y: window.innerHeight / 2 }};
      const r = el.getBoundingClientRect();
      return {{ x: r.left + r.width / 2, y: r.top + r.height / 2 }};
    }}

    function moveTo(sel) {{
      const p = getCenter(sel);
      pointer.style.left = p.x + 'px';
      pointer.style.top = p.y + 'px';
    }}

    function clickAt(sel) {{
      const p = getCenter(sel);
      ring.style.left = p.x + 'px';
      ring.style.top = p.y + 'px';
      ring.classList.remove('pop');
      void ring.offsetWidth;
      ring.classList.add('pop');
    }}

    function scrollToBottom() {{
      if (stage) stage.scrollTop = stage.scrollHeight;
    }}

    function schedule(ratio, fn) {{
      setTimeout(fn, Math.max(50, Math.round(ratio * DURATION * 1000)));
    }}

    CUES.forEach(([ratio, text]) => {{
      schedule(ratio, () => {{
        subtitle.textContent = text;
      }});
    }});

    {script_js}
  </script>
</body>
</html>
"""


def record_scene(html_path: Path, video_dir: Path, width: int, height: int, duration_s: float) -> Path:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": width, "height": height},
            device_scale_factor=1,
            record_video_dir=str(video_dir),
            record_video_size={"width": width, "height": height},
        )
        page = context.new_page()
        page.goto(html_path.as_uri(), wait_until="load")
        time.sleep(duration_s + 0.6)
        video = page.video
        context.close()
        browser.close()
        return Path(video.path())


def mux_av(ffmpeg_exe: str, raw_video: Path, audio_mp3: Path, out_mp4: Path, audio_dur: float) -> None:
    video_dur = get_duration(ffmpeg_exe, raw_video)
    target_dur = max(15.5, audio_dur + 0.8)
    pad_dur = max(0.5, target_dur - video_dur + 0.5)
    vf = f"tpad=stop_mode=clone:stop_duration={pad_dur:.2f},fps=30,format=yuv420p"
    af = f"apad=whole_dur={target_dur:.2f}"
    cmd = [
        ffmpeg_exe,
        "-y",
        "-i",
        str(raw_video),
        "-i",
        str(audio_mp3),
        "-vf",
        vf,
        "-af",
        af,
        "-t",
        f"{target_dur:.2f}",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "25",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg falhou ao gerar {out_mp4}:\n{proc.stderr}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Gera vídeos de onboarding em public/onboarding/.")
    parser.add_argument(
        "--only",
        nargs="+",
        help="IDs dos passos a gerar (ex.: v-apple-pay). Padrão: todos.",
    )
    args = parser.parse_args()
    only_ids = (
        {item.strip() for raw in args.only for item in raw.split(",") if item.strip()}
        if args.only
        else None
    )
    selected_steps = [s for s in STEPS if only_ids is None or s["id"] in only_ids]
    if not selected_steps:
        print(f"Nenhum passo encontrado para --only={args.only}", file=sys.stderr)
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    print(f"Usando ffmpeg: {ffmpeg_exe}")

    with tempfile.TemporaryDirectory(prefix="mutano-onboarding-") as tmp:
        tmp_dir = Path(tmp)
        for step in selected_steps:
            sid = step["id"]
            audio_mp3 = tmp_dir / f"{sid}.mp3"
            print(f"\n[{sid}] Sintetizando narração ({VOICE})...")
            asyncio.run(synthesize_audio(step["narration"], audio_mp3))
            audio_dur = get_duration(ffmpeg_exe, audio_mp3)
            scene_dur = audio_dur
            print(f"[{sid}] Duração do áudio: {audio_dur:.2f}s (alvo final: {max(15.5, audio_dur + 0.8):.2f}s)")

            for variant, w, h, out_name in [
                ("desktop", 1280, 720, step["desktop_file"]),
                ("mobile", 390, 844, step["mobile_file"]),
            ]:
                is_mobile = variant == "mobile"
                html_path = tmp_dir / f"{sid}-{variant}.html"
                html_path.write_text(
                    build_scene_html(step, is_mobile=is_mobile, duration_s=scene_dur),
                    encoding="utf-8",
                )
                vdir = tmp_dir / f"rec-{sid}-{variant}"
                vdir.mkdir(parents=True, exist_ok=True)
                raw_webm = record_scene(html_path, vdir, w, h, scene_dur)
                out_mp4 = OUT_DIR / out_name
                mux_av(ffmpeg_exe, raw_webm, audio_mp3, out_mp4, audio_dur)
                size_kb = out_mp4.stat().st_size / 1024
                final_dur = get_duration(ffmpeg_exe, out_mp4)
                print(f"  -> {out_name}: {final_dur:.2f}s | {size_kb:.1f} KB")

    print(f"\nConcluído! {len(selected_steps) * 2} vídeos gerados em public/onboarding/.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
