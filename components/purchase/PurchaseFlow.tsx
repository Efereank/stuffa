'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import StepProgress from './StepProgress';
import Step1Data, { type Step1Data as Step1DataShape } from './Step1Data';
import Step2Consumption from './Step2Consumption';
import Step3Payment from './Step3Payment';
import Step4Confirmation from './Step4Confirmation';
import { translateRpcError } from '@/lib/utils';
import type {
  ConsumptionProduct,
  CreatedOrder,
  EventDetail,
  OrderDetail,
  PaymentConfig,
} from '@/lib/types';

interface PurchaseFlowProps {
  event: EventDetail;
  eventUrl: string;
  paymentMethods: PaymentConfig[];
  exchangeRate: number;
  consumptionProducts: ConsumptionProduct[];
}

interface CartItem {
  product_id: string;
  quantity: number;
}

/** Duración máxima para completar la compra (10 minutos). */
const ORDER_TIMEOUT_SECONDS = 600;

function orderStorageKeys(slug: string) {
  return {
    token: `order_token_${slug}`,
    startedAt: `order_started_${slug}`,
    step: `order_step_${slug}`,
  };
}

type CancelOrderResult = 'cancelled' | 'processed' | 'error';

/**
 * Cancela una orden pendiente en el servidor para liberar la entrada
 * reservada. Devuelve `processed` si la orden ya fue pagada/verificada.
 */
async function cancelOrderByToken(token: string): Promise<CancelOrderResult> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .rpc('cancel_order_by_customer', { p_token: token })
      .single<{ status: string; code?: string }>();

    if (error) return 'error';
    return data?.status === 'already_processed' ? 'processed' : 'cancelled';
  } catch {
    return 'error';
  }
}

export default function PurchaseFlow({
  event,
  eventUrl,
  paymentMethods,
  exchangeRate,
  consumptionProducts,
}: PurchaseFlowProps) {
  const [step, setStep] = useState(1);
  const [data, setData] = useState<Step1DataShape | null>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [createdOrder, setCreatedOrder] = useState<CreatedOrder | null>(null);
  const [finalOrder, setFinalOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  
  const [startTime, setStartTime] = useState<number>(0);
  const [isExpired, setIsExpired] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true); // 🎯 Recuperando sesión
  const expiringRef = useRef(false); // Evita expirar/cancelar dos veces

  const router = useRouter();

  // Mantiene la tasa de cambio más reciente sin re-ejecutar la restauración
  const exchangeRateRef = useRef(exchangeRate);
  useEffect(() => {
    exchangeRateRef.current = exchangeRate;
  }, [exchangeRate]);

  // ============================================================
  // 🎯 RECUPERAR ORDEN SI SE RECARGÓ LA PÁGINA (LOCALSTORAGE)
  // ============================================================
  useEffect(() => {
    const keys = orderStorageKeys(event.slug);
    let cancelled = false;

    function clearSavedOrder() {
      localStorage.removeItem(keys.token);
      localStorage.removeItem(keys.startedAt);
      localStorage.removeItem(keys.step);
    }

    async function restoreOrder() {
      const savedToken = localStorage.getItem(keys.token);
      if (!savedToken) {
        setIsRestoring(false);
        return;
      }

      const supabase = createClient();
      const { data: order, error: rpcError } = await supabase
        .rpc('get_order_by_access_token', { p_token: savedToken })
        .single<OrderDetail>();

      if (cancelled) return;

      if (rpcError || !order) {
        clearSavedOrder();
        setIsRestoring(false);
        return;
      }

      // Si la orden sigue pendiente o por verificar, la restauramos
      if (order.status === 'pending' || order.status === 'payment_uploaded') {
        const savedStart = Number(localStorage.getItem(keys.startedAt));
        const restoredStart =
          Number.isFinite(savedStart) && savedStart > 0
            ? savedStart
            : Date.now() - 2 * 60 * 1000;
        const elapsedSeconds = Math.floor((Date.now() - restoredStart) / 1000);

        // Una orden pendiente que ya venció se cancela en el servidor para
        // liberar la entrada. Si el pago ya fue subido, no aplica el límite.
        if (
          order.status === 'pending' &&
          elapsedSeconds >= ORDER_TIMEOUT_SECONDS
        ) {
          const result = await cancelOrderByToken(savedToken);
          if (result !== 'error') clearSavedOrder();
          if (!cancelled) setIsRestoring(false);
          return;
        }

        const restoredCart = (order.consumption_items ?? []).map((item) => ({
          product_id: item.product_id,
          quantity: item.quantity,
        }));

        setData({
          name: order.customer_name,
          cedula: '',
          email: order.customer_email || '',
          phone: order.customer_phone,
          age: 18,
          gender: 'M',
          quantity: order.quantity,
          menCount: 0,
          womenCount: 0,
        });
        
        setCreatedOrder({
          id: order.id,
          code: order.code,
          access_token: savedToken,
          qr_token: order.qr_token,
          status: order.status,
          total_usd: order.total_usd,
          total_bs: order.total_bs || 0,
          exchange_rate: order.exchange_rate || exchangeRateRef.current,
          consumption_unit_usd: order.consumption_unit_usd || 0,
          consumption_total_usd: order.consumption_total_usd || 0,
          consumption_total_bs: order.consumption_total_bs || 0,
          event_name: order.event.name,
          event_date: order.event.event_date,
          event_time: order.event.event_time,
          ticket_name: order.ticket_type.name,
          quantity: order.quantity,
        });

        setCartItems(restoredCart);
        setStartTime(restoredStart);
        
        if (order.status === 'payment_uploaded') {
          setFinalOrder(order);
          setStep(4);
        } else {
          // Retomamos el paso en el que estaba el usuario (2 o 3)
          const savedStep = Number(localStorage.getItem(keys.step));
          setStep(savedStep === 2 ? 2 : 3);
        }
      } else {
        clearSavedOrder();
      }
      
      setIsRestoring(false);
    }

    restoreOrder();

    return () => {
      cancelled = true;
    };
  }, [event.slug]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  // 🎯 Guardamos el paso actual para retomar la compra tras una recarga
  useEffect(() => {
    if (isRestoring) return;
    const key = orderStorageKeys(event.slug).step;
    if (step > 1) {
      localStorage.setItem(key, String(step));
    } else {
      localStorage.removeItem(key);
    }
  }, [event.slug, step, isRestoring]);

  const ticketType = event.ticket_types[0];

  function exitToEvent() {
    if (eventUrl.startsWith('http')) {
      window.location.assign(eventUrl);
    } else {
      router.push(eventUrl);
    }
  }

  // ============================================================
  // STEP 1 → STEP 2: crear la orden y arrancar el reloj
  // ============================================================
  async function handleStep1Submit(formData: Step1DataShape) {
    setError(null);
    setIsExpired(false);
    setLoading(true);

    const keys = orderStorageKeys(event.slug);

    // Libera cualquier orden pendiente anterior antes de crear una nueva
    const previousToken =
      createdOrder?.access_token ?? localStorage.getItem(keys.token);
    if (previousToken) {
      await cancelOrderByToken(previousToken);
      setCreatedOrder(null);
    }

    setData(formData);

    const supabase = createClient();
    const { data: order, error: rpcError } = await supabase
      .rpc('create_order', {
        p_event_slug: event.slug,
        p_ticket_type_id: ticketType.id,
        p_customer_name: formData.name,
        p_customer_cedula: formData.cedula,
        p_customer_email: formData.email || null,
        p_customer_phone: formData.phone,
        p_customer_age: formData.age,
        p_customer_gender: formData.gender,
        p_quantity: formData.quantity,
        p_men_count: formData.menCount,
        p_women_count: formData.womenCount,
        p_exchange_rate: exchangeRate,
        p_consumption_items: [], 
      })
      .single<CreatedOrder>();

    setLoading(false);

    if (rpcError || !order) {
      setError(translateRpcError(rpcError?.message ?? ''));
      return;
    }

    // 🎯 GUARDAMOS EL TOKEN PARA QUE NO SE PIERDA LA COMPRA
    localStorage.setItem(keys.token, order.access_token);
    localStorage.setItem(keys.startedAt, String(Date.now()));
    localStorage.setItem(keys.step, '2');

    setStartTime(Date.now()); 
    setCreatedOrder(order);
    setStep(2);
  }

  // ============================================================
  // STEP 2 → STEP 3: guardar consumo
  // ============================================================
  async function handleStep2Next(items: CartItem[]) {
    if (isExpired) {
      setError('El tiempo expiró. Vuelve a empezar.');
      return;
    }

    setError(null);
    setLoading(true);

    if (!createdOrder) {
      setError('No se pudo recuperar la orden.');
      setLoading(false);
      return;
    }

    setCartItems(items);

    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc('update_order_consumption', {
      p_access_token: createdOrder.access_token,
      p_consumption_items: items,
    });

    if (rpcError) {
      setLoading(false);
      setError(translateRpcError(rpcError?.message ?? ''));
      return;
    }

    const { data: updatedOrder } = await supabase
      .rpc('get_order_by_access_token', { p_token: createdOrder.access_token })
      .single<OrderDetail>();

    setLoading(false);

    if (!updatedOrder) {
      setError('Error al actualizar los totales.');
      return;
    }

    setCreatedOrder((prev) => ({
      ...prev!,
      total_usd: updatedOrder.total_usd,
      total_bs: updatedOrder.total_bs ?? prev!.total_bs,
      consumption_total_usd: updatedOrder.consumption_total_usd,
    }));

    setStep(3);
  }

  // ============================================================
  // STEP 3 → STEP 4: finalizar pago
  // ============================================================
  async function handleStep3Next() {
    if (isExpired) {
      setError('El tiempo expiró. Vuelve a empezar.');
      return;
    }

    if (!createdOrder) return;
    setLoading(true);

    const supabase = createClient();
    const { data: order } = await supabase
      .rpc('get_order_by_access_token', { p_token: createdOrder.access_token })
      .single<OrderDetail>();

    setLoading(false);

    if (!order) {
      setError('No se pudo recuperar la orden.');
      return;
    }

    setFinalOrder(order);
    setStep(4);
  }

  // ============================================================
  // 🎯 REINICIAR SI EL TIEMPO EXPIRA
  // ============================================================
  async function handleExpire() {
    if (expiringRef.current) return;
    expiringRef.current = true;

    setIsExpired(true);
    setError('El tiempo para completar esta compra ha expirado. Por favor, vuelve a empezar.');

    // 🎯 CANCELAMOS LA ORDEN EN EL SERVIDOR PARA LIBERAR LA ENTRADA
    const keys = orderStorageKeys(event.slug);
    const token = createdOrder?.access_token ?? localStorage.getItem(keys.token);

    if (token) {
      const result = await cancelOrderByToken(token);
      // Si falla la red conservamos el token para reintentar al recargar
      if (result !== 'error') {
        localStorage.removeItem(keys.token);
        localStorage.removeItem(keys.startedAt);
        localStorage.removeItem(keys.step);
      }
    }

    setTimeout(() => {
      setStep(1);
      setCreatedOrder(null);
      setData(null);
      setCartItems([]);
      setFinalOrder(null);
      setError(null);
      setIsExpired(false);
      setStartTime(0);
      expiringRef.current = false;
    }, 3000);
  }

  // ============================================================
  // PANTALLA DE CARGA (Mientras recupera la orden)
  // ============================================================
  if (isRestoring) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <span className="h-10 w-10 animate-spin rounded-full border-4 border-red-500 border-t-transparent" />
          <p className="text-sm text-white/60">Recuperando tu compra...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl">
      <StepProgress current={step} />

      <div className="rounded-2xl border border-red-950/60 bg-black/60 p-5 shadow-2xl shadow-red-950/20 sm:p-7">
        {error && (
          <p className="mb-5 rounded-lg border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-300">
            {error}
          </p>
        )}

        {loading && (
          <div className="mb-5 flex items-center gap-3 rounded-lg border border-sky-500/30 bg-sky-950/20 px-4 py-3 text-sm text-sky-300">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
            Procesando…
          </div>
        )}

        {step === 1 && (
          <Step1Data
            event={event}
            initialData={data ?? undefined}
            onNext={handleStep1Submit}
            onBack={exitToEvent}
          />
        )}

        {step === 2 && data && (
          <Step2Consumption
            products={consumptionProducts}
            quantity={data.quantity}
            exchangeRate={exchangeRate}
            ticketPriceUsd={ticketType?.price_usd ?? 0}
            eventName={event.name}
            initialItems={cartItems}
            startTime={startTime}         
            onExpire={handleExpire}       
            onNext={handleStep2Next}
            onBack={() => setStep(1)}
          />
        )}

        {step === 3 && createdOrder && (
          <Step3Payment
            methods={paymentMethods}
            totalUsd={createdOrder.total_usd} 
            totalBs={createdOrder.total_bs}
            exchangeRate={exchangeRate}
            accessToken={createdOrder.access_token}
            cartItems={cartItems}
            eventUrl={eventUrl}
            startTime={startTime}         
            onExpire={handleExpire}       
            onNext={handleStep3Next}
            onBack={() => setStep(2)}
          />
        )}

        {step === 4 && finalOrder && <Step4Confirmation order={finalOrder} />}
      </div>
    </div>
  );
}