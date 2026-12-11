import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { Municipio, MunicipioDetail, Semaforo, WLCBreakdown } from '../../../core/models/municipio.model';
import { MunicipioService } from '../../../core/services/municipio.service';
import { RangoMunicipalComponent } from './rango-municipal.component';

describe('RangoMunicipalComponent', () => {
  it('muestra etiquetas de estado y conserva los códigos al filtrar', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const municipio = (nombre: string, semaforo: Semaforo | null): Municipio => {
      const wlc: WLCBreakdown | null = semaforo === null ? null : {
        semaforo,
        indice_wlc: 50,
        etiqueta_viabilidad: '',
        score_acceso_carretera: 0,
        score_proximidad_sanitaria: 0,
        score_conectividad_digital: 0,
        score_acceso_hidrico: 0,
        score_inercia_demografica: 0,
        pesos_aplicados: {},
      };
      return {
        codigo_ine: nombre,
        nombre,
        provincia: 'Madrid',
        comarca: 'Sierra Norte',
        latitud: 0,
        longitud: 0,
        hidratado: true,
        poblacion_actual: null,
        variacion_10a_pct: null,
        cobertura_fibra_pct: null,
        num_ayudas_abiertas: 0,
        wlc,
      };
    };

    const fixture = TestBed.createComponent(RangoMunicipalComponent);
    fixture.componentRef.setInput('municipios', [
      municipio('A', 'VERDE'),
      municipio('B', 'AMBAR'),
      municipio('C', 'ROJO'),
      municipio('D', 'PENDIENTE'),
      municipio('E', null),
    ]);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const states = () => Array.from(page.querySelectorAll('tbody tr')).map(
      (row) => row.querySelectorAll('td')[1].textContent?.trim(),
    );
    expect(states()).toEqual(['Seguro', 'Precaución', 'Peligro', 'Pendiente', 'Pendiente']);

    const select = page.querySelector('select')!;
    expect(Array.from(select.options).map((option) => option.textContent?.trim())).toEqual([
      'Todos', 'Seguro', 'Precaución', 'Peligro', 'Pendiente',
    ]);
    select.value = 'AMBAR';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(states()).toEqual(['Precaución']);
    expect(page.querySelector('tbody')?.textContent).toContain('B');

    select.value = 'PENDIENTE';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(states()).toEqual(['Pendiente', 'Pendiente']);
  });

  it('sincroniza municipios pendientes de forma secuencial y tolera errores individuales', async () => {
    const called: string[] = [];
    const detailOk: MunicipioDetail = {
      codigo_ine: '28069',
      nombre: 'La Hiruela',
      provincia: 'Madrid',
      comarca: 'Sierra Norte',
      latitud: 41.077,
      longitud: -3.455,
      hidratado: true,
      origen_datos: 'INGESTA_EN_VIVO_GUARDADA_EN_BD',
      poblacion_inicial_10a: 60,
      poblacion_actual: 78,
      variacion_10a_pct: 30,
      preserva_masa_critica: false,
      inercia_demografica: 'RECUPERACION',
      infraestructura: {
        distancia_carretera_km: 0.2,
        distancia_recurso_hidrico_km: 0.5,
        cobertura_fibra_pct: 90,
        cobertura_movil_pct: 95,
        fecha_actualizacion: '2026-01-01',
      },
      wlc: {
        indice_wlc: 82,
        semaforo: 'VERDE',
        etiqueta_viabilidad: 'Viabilidad favorable',
        score_acceso_carretera: 95,
        score_proximidad_sanitaria: 70,
        score_conectividad_digital: 91,
        score_acceso_hidrico: 85,
        score_inercia_demografica: 75,
        pesos_aplicados: {},
      },
      urgencias_mas_cercana: null,
      convocatorias: [],
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: MunicipioService,
          useValue: {
            getMunicipioDetail: (codigo: string) => {
              called.push(codigo);
              if (codigo === '28999') {
                return throwError(() => new Error('Timeout simulado'));
              }
              return of(detailOk);
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(RangoMunicipalComponent);
    const synced: Municipio[] = [];
    fixture.componentInstance.municipioSynced.subscribe((m) => synced.push(m));
    fixture.componentRef.setInput('municipios', [
      {
        codigo_ine: '28078',
        nombre: 'Madarcos',
        provincia: 'Madrid',
        comarca: 'Sierra Norte',
        latitud: 41.048,
        longitud: -3.582,
        hidratado: true,
        poblacion_actual: 69,
        variacion_10a_pct: 35,
        cobertura_fibra_pct: 100,
        num_ayudas_abiertas: 1,
        wlc: {
          indice_wlc: 96,
          semaforo: 'VERDE',
          etiqueta_viabilidad: 'Favorable',
          score_acceso_carretera: 100,
          score_proximidad_sanitaria: 90,
          score_conectividad_digital: 100,
          score_acceso_hidrico: 95,
          score_inercia_demografica: 90,
          pesos_aplicados: {},
        },
      },
      {
        codigo_ine: '28999',
        nombre: 'Pueblo Con Error',
        provincia: 'Madrid',
        comarca: 'Sierra Norte',
        latitud: 41.0,
        longitud: -3.5,
        hidratado: false,
        poblacion_actual: null,
        variacion_10a_pct: null,
        cobertura_fibra_pct: null,
        num_ayudas_abiertas: 0,
        wlc: null,
      },
      {
        codigo_ine: '28069',
        nombre: 'La Hiruela',
        provincia: 'Madrid',
        comarca: 'Sierra Norte',
        latitud: 41.077,
        longitud: -3.455,
        hidratado: false,
        poblacion_actual: null,
        variacion_10a_pct: null,
        cobertura_fibra_pct: null,
        num_ayudas_abiertas: 0,
        wlc: null,
      },
    ]);
    await fixture.whenStable();

    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button');
    expect(button?.textContent).toContain('Sincronizar pendientes (2)');
    button?.click();
    await fixture.whenStable();

    expect(called).toEqual(['28999', '28069']);
    expect(synced.length).toBe(1);
    expect(synced[0].codigo_ine).toBe('28069');
    expect(synced[0].hidratado).toBe(true);
    expect(synced[0].wlc?.semaforo).toBe('VERDE');
    expect(fixture.componentInstance.syncMessage).toContain('1 actualizados');
    expect(fixture.componentInstance.syncMessage).toContain('1 con error');
    fixture.destroy();
  });
});
