import prisma from '../prisma';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AppError } from '../utils/AppError';
import { randomBytes } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { jwtSecret } from '../utils/jwtSecret';

export type DadosUsuario = {
  nome: string;
  email: string;
  senhaPlana: string;
  avatar?: string;
  cidade?: string;
  idade?: number;
  profissao?: string;
  instagram?: string;
  facebook?: string;
  youtube?: string;
  site?: string;
  telefone?: string;
};

export class UsuarioService {
  async loginGoogle(idToken: unknown) {
    if (typeof idToken !== 'string' || !idToken || idToken.length > 8192) {
      throw new AppError('Informe um token do Firebase válido.', 400);
    }
    const projectId = process.env.FIREBASE_PROJECT_ID;
    if (!projectId) throw new AppError('Login Google indisponível.', 503);
    const app = getApps()[0] ?? initializeApp({ projectId });
    const identidade = await getAuth(app).verifyIdToken(idToken).catch(() => {
      throw new AppError('Token do Firebase inválido.', 401);
    });
    if (identidade.firebase.sign_in_provider !== 'google.com' ||
        !identidade.email_verified || !identidade.email) {
      throw new AppError('Entre com uma conta Google verificada.', 401);
    }
    const secret = jwtSecret();
    let usuario = await prisma.usuario.findUnique({ where: { firebaseUid: identidade.uid } });
    if (!usuario) {
      const email = identidade.email.toLowerCase();
      const existente = await prisma.usuario.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
      });
      if (existente) throw new AppError('Este e-mail já está cadastrado. Entre com sua senha.', 409);
      usuario = await prisma.usuario.upsert({
        where: { firebaseUid: identidade.uid },
        update: {},
        create: {
          firebaseUid: identidade.uid,
          email,
          nome: identidade.name || email,
          avatar: identidade.picture,
          senha: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
        },
      });
    }
    const { id, nome, email, avatar } = usuario;
    return { token: jwt.sign({ id }, secret, { expiresIn: '1d' }), usuario: { id, nome, email, avatar } };
  }

  // Cria um novo usuário
  async criarUsuario(dados: DadosUsuario) {
    // Verifica se já existe um usuário com o mesmo email
    const usuarioExiste = await prisma.usuario.findUnique({
      where: { email: dados.email },
    });

    if (usuarioExiste) {
      throw new AppError('Já existe um usuário com este email.', 400);
    }

    // Criptografa a senha antes de salvar no banco de dados
    const hashSenha = await bcrypt.hash(dados.senhaPlana, 10);

    // Salva o novo usuário no banco
    const usuario = await prisma.usuario.create({
      data: {
        nome: dados.nome,
        email: dados.email,
        senha: hashSenha,
        avatar: dados.avatar,
        cidade: dados.cidade,
        idade: dados.idade,
        profissao: dados.profissao,
        instagram: dados.instagram,
        facebook: dados.facebook,
        youtube: dados.youtube,
        site: dados.site,
        telefone: dados.telefone,
      },
    });

    // Retorna os dados principais por motivos de segurança
    return {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
    };
  }

  // Realiza o login do usuário e retorna um Token JWT
  async login(email: string, senhaPlana: string) {
    // Busca o usuário pelo email
    const usuario = await prisma.usuario.findUnique({
      where: { email },
    });

    if (!usuario) {
      throw new AppError('Email ou senha incorretos.', 401);
    }

    // Compara a senha enviada com a hash salva no banco
    const senhaValida = await bcrypt.compare(senhaPlana, usuario.senha);

    if (!senhaValida) {
      throw new AppError('Email ou senha incorretos.', 401);
    }

    // Gera um token JWT contendo o ID do usuário (válido por 1 dia)
    const secret = jwtSecret();
    const token = jwt.sign({ id: usuario.id }, secret, { expiresIn: '1d' });

    return {
      token,
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
      },
    };
  }

  // Lista todos os usuários (sem exibir a senha)
  async listarUsuarios() {
    const usuarios = await prisma.usuario.findMany({
      select: {
        id: true,
        nome: true,
        email: true,
        criadoEm: true,
      },
    });
    return usuarios;
  }
  // Busca o perfil do usuário logado
  async buscarPerfil(id: number) {
    const usuario = await prisma.usuario.findUnique({
      where: { id },
      select: {
        id: true,
        nome: true,
        email: true,
        avatar: true,
        cidade: true,
        idade: true,
        profissao: true,
        instagram: true,
        facebook: true,
        youtube: true,
        site: true,
        telefone: true,
        isAdmin: true,
        criadoEm: true
      }
    });

    if (!usuario) {
      throw new AppError('Usuário não encontrado.', 404);
    }
    return usuario;
  }

  // Atualiza os dados do usuário
  async atualizarUsuario(id: number, dados: Partial<DadosUsuario>) {
    const usuarioExiste = await prisma.usuario.findUnique({ where: { id } });
    if (!usuarioExiste) {
      throw new AppError('Usuário não encontrado.', 404);
    }

    let hashSenha = usuarioExiste.senha;
    if (dados.senhaPlana) {
      hashSenha = await bcrypt.hash(dados.senhaPlana, 10);
    }

    const usuarioAtualizado = await prisma.usuario.update({
      where: { id },
      data: {
        nome: dados.nome,
        email: dados.email,
        senha: hashSenha,
        avatar: dados.avatar,
        cidade: dados.cidade,
        idade: dados.idade,
        profissao: dados.profissao,
        instagram: dados.instagram,
        facebook: dados.facebook,
        youtube: dados.youtube,
        site: dados.site,
        telefone: dados.telefone,
      },
      select: { id: true, nome: true, email: true }
    });

    return usuarioAtualizado;
  }

  // Deleta o usuário
  async deletarUsuario(id: number) {
    const usuarioExiste = await prisma.usuario.findUnique({ where: { id } });
    if (!usuarioExiste) {
      throw new AppError('Usuário não encontrado.', 404);
    }

    await prisma.usuario.delete({ where: { id } });
  }
}
